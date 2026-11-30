#include <mosquitto.h>
#include <cjson/cJSON.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define LEASE_PREFIX "wditgf-lease-"
#define DEADLINE_DIGITS 10
#define ID_DIGITS 32
#define NAME_LENGTH (sizeof(LEASE_PREFIX) - 1 + DEADLINE_DIGITS + 1 + ID_DIGITS)
#define CONTROL_TOPIC "$CONTROL/wditgf/lease-guard/v1"
#define RESPONSE_TOPIC CONTROL_TOPIC "/response"

struct active_lease {
    struct mosquitto *client;
    char username[NAME_LENGTH + 1];
    int64_t deadline;
    struct active_lease *next;
};

struct guard {
    char *management_user;
    char *dynsec_file;
    struct active_lease *active;
};

static bool is_hex(const char *value, size_t length)
{
    for (size_t i = 0; i < length; i++) {
        if (!((value[i] >= '0' && value[i] <= '9') ||
              (value[i] >= 'a' && value[i] <= 'f'))) return false;
    }
    return true;
}

/* The deadline is in the immutable Dynamic Security username, so it survives
 * broker restart without an API call or a second state file. */
static bool lease_deadline(const char *username, int64_t *result)
{
    const size_t prefix_length = sizeof(LEASE_PREFIX) - 1;
    if (!username || strlen(username) != NAME_LENGTH ||
        strncmp(username, LEASE_PREFIX, prefix_length) != 0) return false;

    const char *digits = username + prefix_length;
    int64_t deadline = 0;
    for (size_t i = 0; i < DEADLINE_DIGITS; i++) {
        if (digits[i] < '0' || digits[i] > '9') return false;
        deadline = deadline * 10 + digits[i] - '0';
    }
    if (digits[DEADLINE_DIGITS] != '-' ||
        !is_hex(digits + DEADLINE_DIGITS + 1, ID_DIGITS)) return false;
    *result = deadline;
    return true;
}

static bool is_management(const struct guard *guard, const char *username)
{
    return username && strcmp(username, guard->management_user) == 0;
}

static bool active_at(int64_t deadline, time_t now)
{
    return now != (time_t)-1 && (int64_t)now < deadline;
}

static int check_auth(int event, void *event_data, void *userdata)
{
    (void)event;
    struct mosquitto_evt_basic_auth *data = event_data;
    const struct guard *guard = userdata;
    int64_t deadline;
    if (is_management(guard, data->username) ||
        (lease_deadline(data->username, &deadline) && active_at(deadline, time(NULL)))) {
        return MOSQ_ERR_PLUGIN_DEFER;
    }
    return MOSQ_ERR_AUTH;
}

static int check_acl(int event, void *event_data, void *userdata)
{
    (void)event;
    const struct mosquitto_evt_acl_check *data = event_data;
    const struct guard *guard = userdata;
    const char *username = mosquitto_client_username(data->client);
    if (is_management(guard, username)) return MOSQ_ERR_PLUGIN_DEFER;
    int64_t deadline;
    if (!lease_deadline(username, &deadline) || !active_at(deadline, time(NULL))) {
        return MOSQ_ERR_ACL_DENIED;
    }
    return MOSQ_ERR_PLUGIN_DEFER;
}

static int remember_client(int event, void *event_data, void *userdata)
{
    (void)event;
    const struct mosquitto_evt_connect *data = event_data;
    struct guard *guard = userdata;
    const char *username = mosquitto_client_username(data->client);
    if (is_management(guard, username)) return MOSQ_ERR_SUCCESS;
    int64_t deadline;
    if (!lease_deadline(username, &deadline) || !active_at(deadline, time(NULL))) {
        mosquitto_kick_client_by_clientid(mosquitto_client_id(data->client), false);
        return MOSQ_ERR_SUCCESS;
    }

    struct active_lease *lease = calloc(1, sizeof(*lease));
    if (!lease) {
        mosquitto_kick_client_by_clientid(mosquitto_client_id(data->client), false);
        return MOSQ_ERR_NOMEM;
    }
    lease->client = data->client;
    memcpy(lease->username, username, sizeof(lease->username));
    lease->deadline = deadline;
    lease->next = guard->active;
    guard->active = lease;
    return MOSQ_ERR_SUCCESS;
}

static int forget_client(int event, void *event_data, void *userdata)
{
    (void)event;
    const struct mosquitto_evt_disconnect *data = event_data;
    struct guard *guard = userdata;
    for (struct active_lease **entry = &guard->active; *entry; entry = &(*entry)->next) {
        if ((*entry)->client != data->client) continue;
        struct active_lease *removed = *entry;
        *entry = removed->next;
        free(removed);
        break;
    }
    return MOSQ_ERR_SUCCESS;
}

static int expire_clients(int event, void *event_data, void *userdata)
{
    (void)event;
    struct mosquitto_evt_tick *data = event_data;
    struct guard *guard = userdata;
    time_t now = time(NULL);
    struct active_lease **entry = &guard->active;
    while (*entry) {
        struct active_lease *lease = *entry;
        if (active_at(lease->deadline, now)) {
            entry = &lease->next;
            continue;
        }
        *entry = lease->next;
        mosquitto_kick_client_by_username(lease->username, false);
        free(lease);
        // Disconnect callbacks can also remove entries.
        entry = &guard->active;
    }
    data->next_ms = 250;
    return MOSQ_ERR_SUCCESS;
}

static cJSON *load_saved_config(const char *path)
{
    FILE *file = fopen(path, "rb");
    if (!file) return NULL;
    long length = fseek(file, 0, SEEK_END) == 0 ? ftell(file) : -1;
    if (length <= 0 || fseek(file, 0, SEEK_SET) != 0) {
        fclose(file);
        return NULL;
    }

    size_t bytes = (size_t)length;
    char *contents = malloc(bytes + 1);
    cJSON *config = NULL;
    if (contents && fread(contents, 1, bytes, file) == bytes) {
        contents[bytes] = '\0';
        config = cJSON_ParseWithLengthOpts(contents, bytes + 1, NULL, true);
    }
    free(contents);
    fclose(file);
    return config;
}

static bool removal_persisted(const char *path, const char *username)
{
    // Dynamic Security acknowledges commands even if its configuration write fails.
    cJSON *config = load_saved_config(path);
    const cJSON *clients = cJSON_GetObjectItemCaseSensitive(config, "clients");
    bool absent = cJSON_IsArray(clients);
    const cJSON *client;
    cJSON_ArrayForEach(client, clients) {
        const char *saved_username = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(client, "username"));
        if (!saved_username || strcmp(saved_username, username) == 0) {
            absent = false;
            break;
        }
    }
    cJSON_Delete(config);
    return absent;
}

/* A probe confirms the guard is loaded. A removal command confirms both the
 * immediate disconnect and the absence of the identity from the restart state. */
static int control(int event, void *event_data, void *userdata)
{
    (void)event;
    const struct mosquitto_evt_control *data = event_data;
    const struct guard *guard = userdata;
    if (!is_management(guard, mosquitto_client_username(data->client))) return MOSQ_ERR_ACL_DENIED;
    const char *payload = data->payload;
    if (!payload || data->payloadlen < ID_DIGITS || !is_hex(payload, ID_DIGITS)) return MOSQ_ERR_INVAL;

    if (data->payloadlen == ID_DIGITS + 1 + NAME_LENGTH && payload[ID_DIGITS] == ' ') {
        char username[NAME_LENGTH + 1] = {0};
        int64_t deadline;
        memcpy(username, payload + ID_DIGITS + 1, NAME_LENGTH);
        if (!lease_deadline(username, &deadline)) return MOSQ_ERR_INVAL;
        int result = mosquitto_kick_client_by_username(username, false);
        if (result != MOSQ_ERR_SUCCESS) return result;
        if (!removal_persisted(guard->dynsec_file, username)) return MOSQ_ERR_UNKNOWN;
    } else if (data->payloadlen != ID_DIGITS) {
        return MOSQ_ERR_INVAL;
    }

    return mosquitto_broker_publish_copy(mosquitto_client_id(data->client), RESPONSE_TOPIC,
        ID_DIGITS, payload, 0, false, NULL);
}

int mosquitto_plugin_version(int count, const int *versions)
{
    for (int i = 0; i < count; i++) {
        if (versions[i] == 5) return 5;
    }
    return -1;
}

struct registration {
    int event;
    MOSQ_FUNC_generic_callback callback;
    const char *topic;
};

static const struct registration callbacks[] = {
    { MOSQ_EVT_BASIC_AUTH, check_auth, NULL },
    { MOSQ_EVT_ACL_CHECK, check_acl, NULL },
    { MOSQ_EVT_CONNECT, remember_client, NULL },
    { MOSQ_EVT_DISCONNECT, forget_client, NULL },
    { MOSQ_EVT_TICK, expire_clients, NULL },
    { MOSQ_EVT_CONTROL, control, CONTROL_TOPIC },
};

int mosquitto_plugin_init(mosquitto_plugin_id_t *id, void **userdata, struct mosquitto_opt *options, int count)
{
    const char *management_user = "admin";
    const char *dynsec_file = NULL;
    for (int i = 0; i < count; i++) {
        if (strcmp(options[i].key, "management_user") == 0) management_user = options[i].value;
        if (strcmp(options[i].key, "dynsec_file") == 0) dynsec_file = options[i].value;
    }
    if (!dynsec_file || !*dynsec_file || !management_user || !*management_user ||
        strncmp(management_user, LEASE_PREFIX, sizeof(LEASE_PREFIX) - 1) == 0) return MOSQ_ERR_INVAL;

    struct guard *guard = calloc(1, sizeof(*guard));
    if (!guard) return MOSQ_ERR_NOMEM;
    guard->management_user = mosquitto_strdup(management_user);
    guard->dynsec_file = mosquitto_strdup(dynsec_file);
    if (!guard->management_user || !guard->dynsec_file) {
        mosquitto_free(guard->management_user);
        mosquitto_free(guard->dynsec_file);
        free(guard);
        return MOSQ_ERR_NOMEM;
    }

    for (size_t i = 0; i < sizeof(callbacks) / sizeof(callbacks[0]); i++) {
        int result = mosquitto_callback_register(id, callbacks[i].event, callbacks[i].callback, callbacks[i].topic, guard);
        if (result != MOSQ_ERR_SUCCESS) {
            while (i > 0) {
                i--;
                mosquitto_callback_unregister(id, callbacks[i].event, callbacks[i].callback, callbacks[i].topic);
            }
            mosquitto_free(guard->management_user);
            mosquitto_free(guard->dynsec_file);
            free(guard);
            return result;
        }
    }
    *userdata = guard;
    return MOSQ_ERR_SUCCESS;
}

int mosquitto_plugin_cleanup(void *userdata, struct mosquitto_opt *options, int count)
{
    (void)options;
    (void)count;
    struct guard *guard = userdata;
    while (guard->active) {
        struct active_lease *removed = guard->active;
        guard->active = removed->next;
        free(removed);
    }
    mosquitto_free(guard->management_user);
    mosquitto_free(guard->dynsec_file);
    free(guard);
    return MOSQ_ERR_SUCCESS;
}
