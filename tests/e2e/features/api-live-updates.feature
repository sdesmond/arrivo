@feat:api-live-updates
Feature: Live updates and stored files for app sessions
  Background:
    Given a scenario-owned checklist API item

  Scenario: An app holding only a bearer token receives a trip's changes
    Given the app signs in over the API holding only a bearer token
    When the app opens the trip live-update stream
    Then the stream answers 200 as an event stream and sends a heartbeat first
    When the app checks a checklist item through the API
    Then the stream delivers an "itinerary-changed" event for the trip

  Scenario: An app learns about a trip created in the same user's browser session
    Given the app signs in over the API holding only a bearer token
    When the app opens the user live-update stream
    Then the stream answers 200 as an event stream and sends a heartbeat first
    When I create another trip in my browser session
    Then the user stream delivers a membership change for the new trip
    And the app finds the new trip in its trip list

  Scenario: An app holding only a bearer token downloads a trip document
    Given the app signs in over the API holding only a bearer token
    And the app uploads a PDF trip document through the API
    When the app requests the "stored document" with its bearer token
    Then the stored document answers 200 with the uploaded bytes

  Scenario Outline: A request without a usable session gets the API error envelope, not a redirect
    Given the app signs in over the API holding only a bearer token
    And the app uploads a PDF trip document through the API
    When the app requests the "<resource>" with "<credential>"
    Then the request answers <status> with code "<code>" and no redirect
    Examples:
      | resource        | credential                          | status | code            |
      | trip stream     | no credentials                      | 401    | unauthenticated |
      | user stream     | no credentials                      | 401    | unauthenticated |
      | stored document | no credentials                      | 401    | unauthenticated |
      | trip stream     | an unknown bearer token             | 401    | unauthenticated |
      | user stream     | an unknown bearer token             | 401    | unauthenticated |
      | stored document | an unknown bearer token             | 401    | unauthenticated |
      | trip stream     | a revoked bearer token              | 401    | unauthenticated |
      | user stream     | a revoked bearer token              | 401    | unauthenticated |
      | stored document | a revoked bearer token              | 401    | unauthenticated |
      | trip stream     | a bearer token and a session cookie | 400    | bad_request     |
      | user stream     | a bearer token and a session cookie | 400    | bad_request     |
      | stored document | a bearer token and a session cookie | 400    | bad_request     |

  Scenario Outline: A stranger to the trip is answered 404
    Given the app signs in over the API holding only a bearer token
    And the app uploads a PDF trip document through the API
    And my checklist API role is "stranger"
    When the app requests the "<resource>" with "its bearer token"
    Then the request answers 404 with code "not_found" and no redirect
    Examples:
      | resource        |
      | trip stream     |
      | stored document |
