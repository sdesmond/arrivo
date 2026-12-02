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

  Scenario: GET /me requires MFA enrollment for a signed-in session
    Given an isolated MFA policy app
    And the "admin" browser is signed in as the policy admin
    When the admin requires MFA for everyone
    And the "profile" browser signs in as the unenrolled policy member
    Then the "profile" browser's profile API answers 403 with code "mfa_enrollment_required"

  Scenario: Foreign collection mutations leave owned rows intact
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    And another user owns a loyalty number, wishlist destination and companion
    When I attempt to edit the foreign companion and delete the foreign collection entries
    Then the foreign companion edit answers 404 and the deletions answer 204
    And the foreign collection rows retain their values and owners

  Scenario: Invalid avatar uploads preserve the current photo
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I upload a valid avatar through the profile API
    And I attempt to upload an oversized avatar through the profile API
    Then the profile API answered 413 with code "payload_too_large"
    And my last successful avatar is still current
    When I attempt to upload an unsupported avatar through the profile API
    Then the profile API answered 422 with code "validation_failed"
    And my last successful avatar is still current

  Scenario: Avatar quota rejection preserves the last successful photo
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I fill the avatar upload quota with valid photos
    And I attempt another valid avatar upload through the profile API
    Then the profile API answered 429 with code "rate_limited"
    And the response includes a positive Retry-After
    And my last successful avatar is still current

  Scenario: Profile and companion travel documents round trip through encrypted storage
    Given a signed-in user with loyalty numbers, wishlist destinations and companions for the profile API
    When I save synthetic user and companion travel document numbers through the profile API
    Then the stored user and companion document numbers are ciphertext that decrypts to the original values
    When I read my profile through the API
    Then my profile and companion include the original document numbers
