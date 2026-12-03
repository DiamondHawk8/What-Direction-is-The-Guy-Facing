# Presentation rehearsal

The presentation tracker is the STM32L476G Discovery. Its USB readings go to
the Python gateway on Windows, through managed Mosquitto on the Argo NAS, and
to the iPhone app. The owner account publishes `demo-001` and manages viewers.
Any unblocked free account can watch **The Guy** after signing in.

## Launch the viewer

From the WDITGF project root in PowerShell, use the HTTPS API address the phone
can reach. Open the Metro QR code in the installed development build.

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = Read-Host 'Argo HTTPS API base URL'
npm.cmd start -- --tunnel
```

For the desktop preview, set the same environment variable and run
`npm.cmd run web -- --localhost`. The browser preview needs the viewer's origin
allowed by the API's CORS policy. **Try a simulation** works without an account.

## Rehearse with the STM32 and iPhone

1. Start the Windows USB gateway in managed mode with the `demo-001` owner and
   the STM32 COM port. Keep the phone away from the board's magnetometer.
2. Open the iPhone app and sign in or create a free viewer account. When The Guy
   is its only visible device, the app connects automatically. A connected
   transport shows **Waiting for a fresh heading** until the first usable sample.
3. Lay the STM32 level and rotate it. Check that the figure and bearing update.
   **Connection details** shows the tracker ID, transport state, and measurement
   time. The USB heading is approximate even when the sensor reports `ok`.
4. Open **Challenge** and tap **Start challenge**. Rotate the STM32 90° clockwise,
   then hold it steady until **Challenge complete!**. A missing reading pauses
   the round and a resumed or replaced stream sets a new baseline.
5. Unplug USB. The gateway may report a sensor error immediately. Otherwise
   confirm the bearing clears within three seconds of the last usable reading.
   Plug it back into the same COM port and confirm fresh readings return.
6. To demonstrate replay, opt in to collection under **Activity**, turn the
   board again, and choose **Replay recent headings**. This plays the last 60
   bearings and their timing from memory. **Back to live** returns to the viewer.
   Use **Stop and clear activity** to discard the history before moving on.

If the broker is connected but the app is still waiting, compare the gateway's
UTC time with the phone and check **Connection details**. A Windows clock error
can put valid-looking packets outside the allowed age window. Use **Sync now**
under Windows **Settings → Time & language → Date & time** and wait for a fresh
sample. The three-second validation rule applies throughout the demo.

## Optional alignment at the gateway

Use the bench procedure in `HEADING_ALIGNMENT.md` in the sibling USB gateway
repo. Mark its forward edge, keep the board level and away from the phone, then
measure the signed differences against magnetic north, east, south, and west.
Use a common offset only if the differences are consistent. With variable
errors, leave alignment at zero and describe the bearing as approximate.

From the USB gateway folder in PowerShell, inspect or reset the offset with
these commands. Restart the gateway after changing it.

```powershell
.\.venv\Scripts\python.exe .\usb_gateway.py --device-id demo-001 --show-heading-offset
.\.venv\Scripts\python.exe .\usb_gateway.py --device-id demo-001 --reset-heading-offset
```

Set a measured offset and inspect the saved value.

```powershell
$alignment = Read-Host 'Measured signed alignment in degrees'
.\.venv\Scripts\python.exe .\usb_gateway.py --device-id demo-001 --set-heading-offset $alignment
.\.venv\Scripts\python.exe .\usb_gateway.py --device-id demo-001 --show-heading-offset
```
