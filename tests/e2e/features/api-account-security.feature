@feat:api-account-security
Feature: Account security API
  Scenario: Sign out everywhere ends the session and revokes every earlier one
    Given a signed-in user for the account security API
    When I sign out everywhere through the API
    Then the account security API answered 200 with a sign-in redirect and the signed-out-everywhere notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API

  Scenario: Sign out everywhere without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I sign out everywhere through the API
    Then the account security API answered 401 with code "unauthenticated"

  Scenario: Listing sessions shows browsers and apps with exactly one current
    Given a signed-in user for the account security API
    And I have another session
    When I list my sessions through the API
    Then the session list has my current browser and my other session, newest used first, with one current

  Scenario: Listing sessions without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I list my sessions through the API
    Then the account security API answered 401 with code "unauthenticated"

  Scenario: Removing another user's session answers 404 and deletes nothing
    Given a signed-in user for the account security API
    And another user has a session
    When I remove that session through the API
    Then the account security API answered 404 with code "not_found"
    And the other user's session still exists
    And my session still works

  Scenario: Removing an unknown session answers 404
    Given a signed-in user for the account security API
    When I remove an unknown session through the API
    Then the account security API answered 404 with code "not_found"
    And my session still works

  Scenario: Removing my own other session answers 204, signs it out and keeps my session
    Given a signed-in user for the account security API
    And I have another session
    When I remove that session through the API
    Then the account security API answered 204 with no body
    And that session is gone
    And that session's token is refused by the API
    And my session still works

  Scenario: Removing the current session signs it out, expires the session cookie and keeps the device cookie
    Given a signed-in user for the account security API
    And this browser has a session
    When I remove that session through the API
    Then the account security API answered 200 with a sign-in redirect
    And the response expires the session cookie
    And the response leaves the device cookie alone
    And that session is gone
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API

  Scenario: A session revoked after it authenticated and before its write takes the lock is refused
    Given a signed-in user for the account security API
    And I have another session
    And another transaction holds my account row lock
    When that session asks the API to sign out everywhere
    And that session is revoked while its request waits on the account lock
    And my account row lock is released
    Then that session's request answered 401 with code "unauthenticated"
    And no sign-out everywhere took effect
    And my session still works

  Scenario: A session revoked after it authenticated and before its deletion takes the lock cannot delete the account
    Given a signed-in user for the account security API
    And I have another session
    And another transaction holds my account row lock
    When that session asks the API to delete my account
    And that session is revoked while its request waits on the account lock
    And my account row lock is released
    Then that session's request answered 401 with code "unauthenticated"
    And my account still exists
    And my session still works

  Scenario: A live session revoking a different device keeps its own access
    Given a signed-in user for the account security API
    And I have another session
    When I remove that session through the API
    Then the account security API answered 204 with no body
    And that session is gone
    And my session still works

  Scenario: Removing a session without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I remove an unknown session through the API
    Then the account security API answered 401 with code "unauthenticated"

  Scenario: Changing the password ends the session and revokes every earlier one
    Given a signed-in user for the account security API
    When I change my password through the API to "changed-pass-1"
    Then the account security API answered 200 with a sign-in redirect and the password-changed notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API

  Scenario: A browser forgotten by a password change signs in as a new browser
    Given a signed-in user for the account security API
    When I change my password through the API to "changed-pass-1"
    And I sign in with the password "changed-pass-1"
    Then I should be redirected to the trips page
    And this browser holds a new device cookie

  Scenario: Turning MFA off ends the session and revokes every earlier one
    Given a signed-in user for the account security API
    And my account has two-factor authentication on
    When I turn off MFA through the API with my password and a recovery code
    Then the account security API answered 200 signed out to "/sign-in?notice=mfa-disabled"
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API

  Scenario: Changing the password while locked out answers 429 with a retry delay
    Given a signed-in user for the account security API
    And the password change is locked for my account
    When I change my password through the API to "changed-pass-1"
    Then the account security API answered 429 with code "locked_out"
    And the response says when to retry
    And my session still works

  Scenario: Parallel wrong current passwords cannot exceed the failure budget
    Given a signed-in user for the account security API
    When I send ten wrong current passwords at once through the API
    Then no more wrong passwords were checked than the failure budget allows
    And the rest were refused with code "locked_out"

  Scenario: Parallel wrong passwords cannot exceed the account deletion budget
    Given a signed-in user for the account security API
    When I send ten wrong attempts at once to "/api/v1/me/delete" through the API
    Then no more wrong attempts were checked than the failure budget allows
    And the rest were refused with code "locked_out"
    And my session still works

  Scenario: Parallel wrong confirmation codes cannot exceed the MFA code budget
    Given a signed-in user for the account security API
    When I start MFA setup through the API
    And I send ten wrong attempts at once to "/api/v1/me/mfa/confirm" through the API
    Then no more wrong attempts were checked than the failure budget allows
    And the rest were refused with code "locked_out"

  Scenario: Parallel wrong factors cannot exceed the budget when regenerating recovery codes
    Given a signed-in user for the account security API
    And my account has two-factor authentication on
    When I send ten wrong attempts at once to "/api/v1/me/mfa/recovery-codes" through the API
    Then no more wrong attempts were checked than the failure budget allows
    And the rest were refused with code "locked_out"

  Scenario: Parallel wrong factors cannot exceed the budget when turning MFA off
    Given a signed-in user for the account security API
    And my account has two-factor authentication on
    When I send ten wrong attempts at once to "/api/v1/me/mfa/disable" through the API
    Then no more wrong attempts were checked than the failure budget allows
    And the rest were refused with code "locked_out"
    And two-factor authentication is still on for my account

  Scenario: A new password that breaks the rules answers 422 with the rules
    Given a signed-in user for the account security API
    When I change my password through the API to "short"
    Then the account security API answered 422 with code "validation_failed"
    And the error names the "newPassword" field and carries the password rules
    And my session still works

  Scenario: A wrong current password answers 422 and keeps the session
    Given a signed-in user for the account security API
    When I change my password through the API giving the wrong current password
    Then the account security API answered 422 with code "validation_failed"
    And the error names the "currentPassword" field
    And my session still works

  Scenario: Changing the password without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I change my password through the API to "changed-pass-1"
    Then the account security API answered 401 with code "unauthenticated"

  Scenario: Starting MFA setup answers the secret and a QR code
    Given a signed-in user for the account security API
    When I start MFA setup through the API
    Then the account security API answered 200 with a setup secret and QR code

  Scenario: Confirming MFA setup ends the session and returns the recovery codes
    Given a signed-in user for the account security API
    When I start MFA setup through the API
    And I confirm MFA setup through the API with the current code
    Then the account security API answered 200 with ten recovery codes and the mfa-enabled notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API

  Scenario: A wrong confirmation code answers 422 and keeps the session
    Given a signed-in user for the account security API
    When I start MFA setup through the API
    And I confirm MFA setup through the API with the code "000000"
    Then the account security API answered 422 with code "validation_failed"
    And the error names the "code" field
    And my session still works

  Scenario: Confirming MFA setup while locked out answers 429 with a retry delay
    Given a signed-in user for the account security API
    And the MFA code check is locked for my account
    When I confirm MFA setup through the API with the code "123456"
    Then the account security API answered 429 with code "locked_out"
    And the response says when to retry

  Scenario: Confirming MFA setup without starting it answers 409
    Given a signed-in user for the account security API
    When I confirm MFA setup through the API with the code "123456"
    Then the account security API answered 409 with code "conflict"

  Scenario: MFA setup without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I start MFA setup through the API
    Then the account security API answered 401 with code "unauthenticated"

  Scenario: A cross-site request to turn MFA off is refused and MFA stays on
    Given a signed-in user for the account security API
    And my account has two-factor authentication on
    When a cross-site page asks the API to turn MFA off with my password and a recovery code
    Then the account security API answered 403 with code "forbidden"
    And two-factor authentication is still on for my account

  Scenario: A cross-site deletion request is refused and the account survives
    Given a signed-in user for the account security API
    When a cross-site page asks the API to delete my account with my password
    Then the account security API answered 403 with code "forbidden"
    And my session still works

  Scenario: Deleting an account ends the session and records one deletion
    Given a signed-in user for the account security API
    When I delete my account through the API
    Then the account security API answered 200 with a sign-in redirect
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    And the account is gone with one deletion event

  Scenario: Every account security flow works in sequence on one account
    Given a signed-in user for the account security API
    When I start MFA setup through the API
    And I confirm MFA setup through the API with the current code
    Then the account security API answered 200 with ten recovery codes and the mfa-enabled notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    When I sign in with my password
    And I enter the next code from my authenticator app
    Then I should be redirected to the trips page
    When I note my current session
    And I regenerate my recovery codes through the API with a recovery code
    Then the account security API answered 200 with ten new recovery codes
    And my session still works
    Given I have another session
    When I remove that session through the API
    Then the account security API answered 204 with no body
    And that session is gone
    And my session still works
    When I turn off MFA through the API with my password and a recovery code
    Then the account security API answered 200 signed out to "/sign-in?notice=mfa-disabled"
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    When I sign in with my password
    Then I should be redirected to the trips page
    When I note my current session
    And I change my password through the API to "changed-pass-1"
    Then the account security API answered 200 with a sign-in redirect and the password-changed notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    When I sign in with the password "changed-pass-1"
    Then I should be redirected to the trips page
    When I note my current session
    And I sign out everywhere through the API
    Then the account security API answered 200 with a sign-in redirect and the signed-out-everywhere notice
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    When I sign in with the password "changed-pass-1"
    Then I should be redirected to the trips page
    When I note my current session
    And I delete my account through the API with the password "changed-pass-1"
    Then the account security API answered 200 with a sign-in redirect
    And the response expires the session cookie
    And a follow-up API call is unauthenticated
    And the session I had before is refused by the API
    And the account is gone with one deletion event
    And reloading the page lands on the sign-in page
