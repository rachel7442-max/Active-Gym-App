# App tests

Run every test before putting a change on GitHub:

    ./tests/run-all.sh

The tests open the app in headless Chrome and use a **pretend Supabase**, so the real project and its data are never touched.
It should end with `ALL TESTS PASSED`.

| File | What it checks |
| --- | --- |
| test-fixes.js | Sync safety: big files, failed uploads/downloads, wrong phone clock, email-link sign-in, account switching |
| test-fixes2.js | Account switching, pop-up buttons, voice notes, backup/restore, double taps, Excel formulas |
| test-batch3.js | Version notes, attendance from two phones, Undo, backup reminder, plain messages, Speak language, safety layer |
| test-code.js | Forgot password with the 6-digit code and with the email link |
| test-net.js | Time limits when the cloud doesn't answer; opening on a weak signal and with no internet |
| test-swipe.js | Swipe down to close pop-ups; Speak to type a to-do |
| test-batch4.js | "Didn't come", Excel files with a wrong name, cleaning unreadable entries, notification texts |
| test-batch5.js | Hourly teacher pay, hours by email, changing a day, "Class didn't happen" |
| test-android-mail.js | Reading hours emails on a pretend phone (run by hand) |
| test-android-notif.js | Morning and afternoon notifications on a pretend phone (run by hand, like test-android.js) |
| test-csp-import.js | Excel import and file links with the safety layer on |

Needs Node.js, Python 3 and Google Chrome (set `CHROME=/path/to/chrome` if it isn't in the usual Mac place).
