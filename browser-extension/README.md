# CRM API Debugger (Edge/Chrome Extension)

This browser extension captures and filters API traffic from the active tab so you can quickly isolate failing CRM endpoints in noisy pages.

## Features

- Captures requests using browser network APIs.
- Focus view for failures (4xx/5xx and network errors).
- Filters: status preset, method, include and exclude domains, URL search.
- Toggle capture pause and clear session for active tab.
- One-click telemetry hide preset for noisy CRM pages.

## Install in Microsoft Edge

1. Open edge://extensions
2. Enable Developer mode.
3. Click Load unpacked.
4. Select the folder: browser-extension

## Use

1. Open any web page.
2. Open the extension popup.
3. Set filters and inspect failed API calls.
4. Use Hide Telemetry to reduce noise.
5. Use Pause or Clear when tracing a specific action.

## Notes

- This MVP stores captured events in memory for the current extension process.
- Network filters are scoped to the active tab in the popup view.
