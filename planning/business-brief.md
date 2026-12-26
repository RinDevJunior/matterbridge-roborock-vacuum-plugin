## Business Brief

### 🟢 What Will Change
- A newer code checker found 531 problems. We will fix all of them.
- No checking rule will be turned off.
- Inside the code, device data is now built in the official way of the smart home library.
- Some number fields are now described as "a known code or any number". This matches what the vacuum really sends.
- Production code is changed first. Tests are changed after.

### 🔵 User/Operational Impact
- Users should see no difference.
- Settings, logs and room lists stay the same.

### ⚪ What Will Not Change
- No new features.
- No changes to the checking rules.
- The data sent to the smart home app stays the same.

### 🟡 Risks or Questions
- We found one risk. When a room is skipped, the progress screen could stop updating. The plan includes a fix and a new test for it.
- We tested with a local copy and a local test server. We did not test with a real vacuum or a phone app.
- The command line tool that lists devices has no automatic test. The change there only affects type labels, so the risk is very small.
- The code will state that the cloud sends a known vacuum model. It does not check this. It did not check before either.
