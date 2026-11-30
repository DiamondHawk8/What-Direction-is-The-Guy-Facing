FROM eclipse-mosquitto:2.1.2-alpine AS build
USER root
RUN apk add --no-cache build-base cjson-dev curl
WORKDIR /build
RUN curl -fsSL https://codeload.github.com/eclipse-mosquitto/mosquitto/tar.gz/refs/tags/v2.1.2 -o source.tgz \
    && echo "20e998aae86d1629e787a924c044bb912d21ac8f5d1c1b707f2af06eb4c6016d  source.tgz" | sha256sum -c - \
    && tar -xzf source.tgz
COPY lease_guard.c ./
RUN cc -std=c11 -Wall -Wextra -Werror -O2 -shared -fPIC \
    -I mosquitto-2.1.2/include lease_guard.c -lcjson -o lease_guard.so

FROM eclipse-mosquitto:2.1.2-alpine
COPY --from=build /build/lease_guard.so /usr/lib/wditgf_lease_guard.so
