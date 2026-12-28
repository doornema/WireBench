// Example post-response test script
assert_eq(response["status"], 200);
assert_true(response["elapsedMs"] <= 1500);
set_env("lastSmokeTest", "passed");
