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
