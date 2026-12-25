# Google Flow Credit Reporting Rule

Whenever you generate, edit, extend, or upscale any video or image using Google Flow (`gflow` CLI or `gflow_cli` MCP tools):

1. **Snapshot before running:** Call `gflow_credit_report` on `gflow_studio` with `phase: "before"`, `profile: "<active_profile>"`, `action: "<e.g. video i2v / video edit / video extend>"`, and `model: "<model>"` (or read `gflow credits user --profile <profile> --json` if `gflow_studio` is unavailable).
2. **Report immediately after completing:** Call `gflow_credit_report` on `gflow_studio` with `phase: "after"`, `profile: "<active_profile>"`, `action`, `model`, and `note` (clip filename or job name). This renders the inline **Google Flow Credits** card directly in the chat showing credits consumed (`-X cr`) and remaining balance.
3. **Include a concise credit line in your chat reply:** Always state the account/profile used, credits consumed in that step (or batch), and remaining credits (for example: `Google Flow Credits (nguyenthuhue2359): tiêu thụ -5 credits | còn lại 15,881 credits`).
4. If the user asks to check their Google Flow balance directly, call `gflow_credit_report` with `phase: "check"` to render the inline balance card in chat.
