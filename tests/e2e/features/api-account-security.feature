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

  Scenario: Removing another user's trusted device answers 204 and deletes nothing
    Given a signed-in user for the account security API
    And another user has a trusted device
    When I remove that device through the API
    Then the account security API answered 204 with no body
    And the other user's trusted device still exists
    And my session still works

  Scenario: Removing my own other browser answers 204 and keeps my session
    Given a signed-in user for the account security API
    And I have another trusted browser
    When I remove that device through the API
    Then the account security API answered 204 with no body
    And that trusted device is gone
    And my session still works

  Scenario: Removing the current browser signs it out and expires both cookies
    Given a signed-in user for the account security API
    And this browser is a trusted device
    When I remove that device through the API
    Then the account security API answered 200 with a sign-in redirect
    And the response expires the session cookie
    And the response expires the device cookie
    And that trusted device is gone
    And a follow-up API call is unauthenticated

  Scenario: Removing a trusted device without a session is unauthenticated
    Given a signed-in user for the account security API
    And I am signed out for the account security API
    When I remove an unknown device through the API
    Then the account security API answered 401 with code "unauthenticated"
