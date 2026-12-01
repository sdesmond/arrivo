@feat:api-profile
Feature: Profile API
  Scenario: GET /me returns the profile with ordered collections and no secrets
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I read my profile through the API
    Then the profile API answered 200
    And the profile has no credential fields
    And the profile lists loyalty numbers, wishlist destinations and companions in position order

  Scenario: GET /me without a session is unauthenticated
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    And I am signed out for the profile API
    When I read my profile through the API
    Then the profile API answered 401 with code "unauthenticated"

  Scenario: An unknown key is refused and nothing is written
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I patch my profile through the API with an unknown key and a new name
    Then the profile API answered 422 with code "validation_failed"
    And my stored name is unchanged

  Scenario: A taken username is a conflict
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    And a different user exists for the profile API
    When I patch my username to the different user's username through the API
    Then the profile API answered 409 with code "conflict"
    And my stored username is unchanged

  Scenario: A keyed PATCH replays its original response without a second write
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I patch my name through the API twice with the same key and the name changes in between
    Then both profile API answers are the same 200 response
    And my stored name is the change made between the two requests
