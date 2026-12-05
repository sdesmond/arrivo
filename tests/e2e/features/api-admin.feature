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
    And the admin API account is gone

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
