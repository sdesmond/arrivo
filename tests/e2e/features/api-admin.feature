@feat:api-admin
Feature: Admin API
  Scenario: A signed-in non-admin is forbidden from an Overview metric and still cannot open /admin
    Given I am signed in as a non-admin for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I request app management at "/admin"
    Then app management is not found

  Scenario: A signed-out caller is unauthenticated
    Given I am signed in as a non-admin for the admin API
    And I am signed out for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 401 with code "unauthenticated"

  Scenario: An admin reads a metric and an unknown metric is not found
    Given I am signed in as an admin for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 200 with an ok number metric
    When I read the "bogus" Overview metric through the admin API
    Then the admin API answered 404 with code "not_found"

  Scenario: An admin deleting their own account through the API ends the session
    Given I am signed in as an admin for the admin API
    When I preview deleting my own account through the admin API
    Then the admin API answered 200 with a deletion preview
    When I delete my own account through the admin API with the previewed fingerprint
    Then the admin API answered 200 with a sign-out redirect
    And the admin API response expires the session cookie
    And a follow-up admin API call is unauthenticated
    And the admin session I had before is refused by the API
    And the admin API account is gone

  Scenario: An admin deleting another completed user removes only that account
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I preview deleting "the other member" through the admin API
    Then the admin API answered 200 with a deletion preview
    When I delete "the other member" through the admin API with the previewed fingerprint
    Then the admin API answered 200 with the deleted identity of "the other member"
    And the admin API account of "the other member" is gone
    And the admin API still has the signed-in admin

  Scenario: An admin deleting a pending user removes the unfinished account
    Given I am signed in as an admin for the admin API
    When I add a fresh user through the admin API
    And I preview deleting "the added user" through the admin API
    Then the admin API answered 200 with an unfinished deletion preview
    When I delete "the added user" through the admin API with the previewed fingerprint
    Then the admin API answered 200 with the deleted identity of "the added user"
    And the admin API account of "the added user" is gone
    And the admin API still has the signed-in admin

  Scenario: A stale fingerprint is a stale conflict and deletes nothing
    Given I am signed in as an admin for the admin API
    When I delete my own account through the admin API with the fingerprint "stale-fingerprint"
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale
    And the admin API account still exists

  Scenario: A non-admin is forbidden from the deletion endpoints
    Given I am signed in as a non-admin for the admin API
    When I preview deleting my own account through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I delete my own account through the admin API with the fingerprint "any"
    Then the admin API answered 403 with code "forbidden"
    And the admin API account still exists

  Scenario: A non-admin is forbidden from the security policy endpoints
    Given I am signed in as a non-admin for the admin API
    When I read the password policy through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I save the MFA policy as "off" expecting "off" through the admin API
    Then the admin API answered 403 with code "forbidden"

  Scenario: An admin reads and saves the password policy, and stale or invalid saves are refused
    Given I am signed in as an admin for the admin API
    When I record the password policy through the admin API
    Then the admin API answered 200 with the recorded policy
    When I save a password policy one character longer through the admin API
    Then the admin API answered 200 with the recorded minimum length plus one
    When I save a password policy against a stale expectation through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale
    When I save a password policy with minimum length 1 through the admin API
    Then the admin API answered 422 with code "validation_failed"
    And the admin API error names the "minLength" field
    When I restore the recorded password policy through the admin API
    Then the admin API answered 200 with the recorded policy

  Scenario: An admin saves the MFA policy and a stale save is refused
    Given I am signed in as an admin for the admin API
    When I save the MFA policy as "off" expecting "off" through the admin API
    Then the admin API answered 200 with MFA policy "off"
    When I save the MFA policy as "off" expecting "on" through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale

  Scenario: An admin pages through privacy-safe Activity filtered by actor, type and inclusive dates
    Given I am signed in as an admin for the admin API
    And I have a scenario-owned Activity history for API paging
    When I read the filtered Activity history through the admin API
    Then the admin API returns the newest 20 matching summaries and a cursor
    When I follow the Activity cursor through the admin API
    Then the admin API returns the matching summary at the lower date boundary

  Scenario: An admin saves retention and a stale expectation is refused
    Given I am signed in as an admin for the admin API
    And Activity retention starts at 90 days
    When I read Activity retention through the admin API
    Then the admin API returns a retention inspection for 90 days
    When I save Activity retention of 180 days expecting 90 through the admin API
    Then the admin API returns committed retention of 180 days
    When I save Activity retention of 365 days expecting 90 through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale
    When I read Activity retention through the admin API
    Then the admin API returns a retention inspection for 180 days

  Scenario: A member cannot read Activity or read or save retention
    Given I am signed in as a non-admin for the admin API
    When I read Activity through the admin API
    Then the admin API answered 403 with code "forbidden"
    When I read Activity retention through the admin API
    Then the admin API answered 403 with code "forbidden"
    When I save Activity retention of 180 days expecting 90 through the admin API
    Then the admin API answered 403 with code "forbidden"

  Scenario: An admin adds a user and the name is then unavailable in any case
    Given I am signed in as an admin for the admin API
    When I add a fresh user through the admin API
    Then the admin API answered 200 with a setup link for the added user
    And the added user is a pending account
    When I check the added username in upper case through the admin API
    Then the admin API reports the username unavailable

  Scenario: Adding an existing username in other casing is a conflict and writes nothing
    Given I am signed in as an admin for the admin API
    When I add a fresh user through the admin API
    And I add the same user again in upper case through the admin API
    Then the admin API answered 409 with code "conflict"
    And the added user has exactly one account

  Scenario: Adding a user refuses an Idempotency-Key
    Given I am signed in as an admin for the admin API
    When I add a fresh user through the admin API with an Idempotency-Key
    Then the admin API answered 400 with code "bad_request"
    And no account exists for the added user

  Scenario: A non-admin is forbidden from the add-user endpoints
    Given I am signed in as a non-admin for the admin API
    When I check a username through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I add a fresh user through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    And no account exists for the added user

  Scenario: An admin promotes a member and a repeat is a no-op
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I set the role of the other member to "admin" through the admin API
    Then the admin API answered 200 with the role "admin" changed
    And the other member is stored with the role "admin"
    When I set the role of the other member to "admin" through the admin API
    Then the admin API answered 200 with the role "admin" unchanged

  Scenario: Promoting an unfinished account is a conflict
    Given I am signed in as an admin for the admin API
    When I add a fresh user through the admin API
    And I set the role of the added user to "admin" through the admin API
    Then the admin API answered 409 with code "conflict"

  Scenario: An unknown user is 404 and an invalid role is 422
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I set the role of an unknown user to "admin" through the admin API
    Then the admin API answered 404 with code "not_found"
    When I set the role of the other member to "owner" through the admin API
    Then the admin API answered 422 with code "validation_failed"
    And the admin API error names the "role" field
    And the other member is stored with the role "member"

  Scenario: An admin sets a user's MFA requirement and a stale expectation is a conflict
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I require MFA for the other member expecting "false" through the admin API
    Then the admin API answered 200 with MFA requirement "on"
    When I require MFA for the other member expecting "false" through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale

  Scenario: A missing MFA target is 404, not a change of admin access
    Given I am signed in as an admin for the admin API
    When I require MFA for an unknown user expecting "false" through the admin API
    Then the admin API answered 404 with code "not_found"

  Scenario: Malformed JSON on an admin route is 400 and writes nothing
    Given I am signed in as an admin for the admin API
    When I send malformed JSON to the admin add-user route
    Then the admin API answered 400 with code "bad_request"
    When I send a non-object JSON body to the admin add-user route
    Then the admin API answered 400 with code "bad_request"

  Scenario: A non-admin is forbidden from changing a role or an MFA requirement
    Given I am signed in as a non-admin for the admin API
    When I set the role of an unknown user to "admin" through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I require MFA for an unknown user expecting "false" through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role

  Scenario: An admin issues a password reset for a member and for themself
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I issue a password reset for "the other member" through the admin API
    Then the admin API answered 200 with a reset link for the other member
    And the other member has one password reset event without a token
    When I issue a password reset for "myself" through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale

  Scenario: An admin reads setup-link state for pending, completed and missing accounts
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I add a fresh user through the admin API
    And I read the setup-link state of "the added user" through the admin API
    Then the admin API answered 200 with setup-link state "unfinished"
    When I read the setup-link state of "the other member" through the admin API
    Then the admin API answered 200 with setup-link state "completed"
    When I read the setup-link state of "an unknown user" through the admin API
    Then the admin API answered 200 with setup-link state "missing"

  Scenario: Regenerating a setup link works for a pending account and is stale for a completed one
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I add a fresh user through the admin API
    And I regenerate the setup link for "the added user" through the admin API
    Then the admin API answered 200 with a new setup link for the added user
    When I regenerate the setup link for "the other member" through the admin API
    Then the admin API answered 409 with code "conflict"
    And the admin API error is stale
    And the admin API issued no password reset for the other member

  Scenario: Password reset and setup-link issuance refuse an Idempotency-Key
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    When I issue a password reset for "the other member" through the admin API with an Idempotency-Key
    Then the admin API answered 400 with code "bad_request"
    When I regenerate the setup link for "the other member" through the admin API with an Idempotency-Key
    Then the admin API answered 400 with code "bad_request"
    And the admin API issued no password reset for the other member

  Scenario: A non-admin is forbidden from the setup-link and password-reset endpoints
    Given I am signed in as a non-admin for the admin API
    When I issue a password reset for "an unknown user" through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I regenerate the setup link for "an unknown user" through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I read the setup-link state of "an unknown user" through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role

  Scenario: An admin completes the whole administration flow and it persists
    Given I am signed in as an admin for the admin API
    And another completed member exists for the admin API
    And Activity retention starts at 90 days
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 200 with an ok number metric
    When I add a fresh user through the admin API
    Then the admin API answered 200 with a setup link for the added user
    When I set the role of the other member to "admin" through the admin API
    Then the admin API answered 200 with the role "admin" changed
    When I require MFA for the other member expecting "false" through the admin API
    Then the admin API answered 200 with MFA requirement "on"
    When I issue a password reset for "the other member" through the admin API
    Then the admin API answered 200 with a reset link for the other member
    When I regenerate the setup link for "the added user" through the admin API
    Then the admin API answered 200 with a new setup link for the added user
    When I record the password policy through the admin API
    And I save a password policy one character longer through the admin API
    Then the admin API answered 200 with the recorded minimum length plus one
    When I restore the recorded password policy through the admin API
    Then the admin API answered 200 with the recorded policy
    When I save the MFA policy as "off" expecting "off" through the admin API
    Then the admin API answered 200 with MFA policy "off"
    When I read Activity through the admin API
    Then the admin API answered 200 with an Activity page
    When I save Activity retention of 180 days expecting 90 through the admin API
    Then the admin API returns committed retention of 180 days
    When I read Activity retention through the admin API
    Then the admin API returns a retention inspection for 180 days
    When I preview deleting my own account through the admin API
    And I delete my own account through the admin API with the previewed fingerprint
    Then the admin API answered 200 with a sign-out redirect
    And the admin API response expires the session cookie
    And a follow-up admin API call is unauthenticated
    And the admin session I had before is refused by the API
    And reloading the page lands on the sign-in page
    And the admin API account is gone
    And the other member is stored with the role "admin"
    And the other member is stored requiring MFA
    And the added user is a pending account

  Scenario: A member is refused by every admin endpoint the contract declares
    Given I am signed in as a non-admin for the admin API
    When I call every admin API endpoint from the contract
    Then every admin API endpoint answered 403 "forbidden" without a required role
    And the admin API calls changed nothing the member could reach

  Scenario: Admin pages use no server action
    Given I am signed in as an admin for the admin API
    When I start watching for server action requests
    And I open and refresh each admin page
    Then no server action was posted to an admin page
