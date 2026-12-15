@feat:api-phone-flow
Feature: The whole phone flow on one session
  Background:
    Given a scenario-owned checklist API item
    And my checklist API role is "manager"
    And my account has two-factor authentication on

  Scenario: A phone holding only a bearer token signs in, syncs, writes, streams and signs out
    When the phone signs in through the API and answers the second factor
    Then the phone holds a session token and a device token and no cookie
    When the phone reads the API metadata and lists its trips
    Then the phone sees the app-sessions capability and its trip
    When the phone reads the trip snapshot and repeats it with the ETag
    Then the phone gets the trip with an ETag and then 304 without a body
    When the phone sends the same keyed note write twice
    Then the second answer is the stored response and one note row exists
    When another client changes the checklist item after the phone read it
    And the phone edits the checklist item with the version it read
    Then the phone gets 412 with code "version_mismatch" and the row keeps the other client's value
    When the phone opens the trip stream and edits the checklist item
    Then the phone receives an "itinerary-changed" event for the trip
    When the phone uploads a PDF and downloads it from its stored URL
    Then the phone gets the same bytes
    When the phone signs out and reuses its token
    Then the phone is refused with 401 and code "unauthenticated"
