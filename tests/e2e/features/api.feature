@feat:api
Feature: API replay, metadata and cascade guarantees
  Background:
    Given a scenario-owned checklist API item

  Scenario Outline: Cascade-deleted client IDs cannot be recreated under a live parent
    Given a scenario-owned cascade replay graph
    When I delete the cascade replay <parent> through the API
    Then the cascade replay IDs are recorded and cannot be recreated

    Examples:
      | parent       |
      | "event"      |
      | "day"        |
      | "checklist"  |
      | "packing"    |
      | "trip"       |

  Scenario Outline: Cached itinerary replay denies access lost after a successful write
    Given the mixed day for the day order API
    And scenario-owned trip notes for the trip note API
    And my checklist API role is "editor"
    When I commit the keyed itinerary operation "<operation>"
    And my checklist API role is "<role>"
    And I replay the exact committed itinerary request
    Then the itinerary replay returns <status> with code "<code>" and preserves the committed snapshot
    Examples:
      | operation        | role     | status | code      |
      | event-create     | viewer   | 403    | forbidden |
      | event-create     | stranger | 404    | not_found |
      | event-edit       | viewer   | 403    | forbidden |
      | event-edit       | stranger | 404    | not_found |
      | event-delete     | viewer   | 403    | forbidden |
      | event-delete     | stranger | 404    | not_found |
      | day-order        | viewer   | 403    | forbidden |
      | day-order        | stranger | 404    | not_found |
      | day-note-create  | viewer   | 403    | forbidden |
      | day-note-create  | stranger | 404    | not_found |
      | day-note-edit    | viewer   | 403    | forbidden |
      | day-note-edit    | stranger | 404    | not_found |
      | day-note-delete  | viewer   | 403    | forbidden |
      | day-note-delete  | stranger | 404    | not_found |
      | trip-note-create | viewer   | 403    | forbidden |
      | trip-note-create | stranger | 404    | not_found |
      | trip-note-edit   | viewer   | 403    | forbidden |
      | trip-note-edit   | stranger | 404    | not_found |
      | trip-note-delete | viewer   | 403    | forbidden |
      | trip-note-delete | stranger | 404    | not_found |
      | trip-note-order  | viewer   | 403    | forbidden |
      | trip-note-order  | stranger | 404    | not_found |
      | day-edit         | viewer   | 403    | forbidden |
      | day-edit         | stranger | 404    | not_found |
      | day-append       | viewer   | 403    | forbidden |
      | day-append       | stranger | 404    | not_found |
      | day-delete       | viewer   | 403    | forbidden |
      | day-delete       | stranger | 404    | not_found |

  Scenario: Changed day order with the same key conflicts and preserves the first order
    Given the mixed day for the day order API
    And my checklist API role is "editor"
    When I PUT the reversed day order with an Idempotency-Key
    Then the day order API returns 200
    And after reload the day stores the reversed order
    When I PUT the original day order with the same Idempotency-Key
    Then the day order API returns 409 with code "conflict"
    And after reload the day stores the reversed order

  Scenario: Sequential keyed retry replays the first result
    Given the checklist API write audit is installed
    When I send 2 keyed checklist API writes of "true" one after another
    Then every keyed checklist API response succeeded with identical JSON and state "true"
    And the checklist API audit shows 1 committed update and 1 replay record

  Scenario: Concurrent keyed retries commit one write
    Given the checklist API write audit is installed
    When I send 4 keyed checklist API writes of "true" at the same time
    Then every keyed checklist API response succeeded with identical JSON and state "true"
    And the checklist API state "true" persists after reload
    And the checklist API audit shows 1 committed update and 1 replay record

  Scenario Outline: Reusing a key for a different request conflicts
    Given the checklist API write audit is installed
    When I send 1 keyed checklist API write of "true" one after another
    And I reuse the checklist API key for a different <change>
    Then the checklist API returns 409 with code "conflict" and no cached result
    And the checklist API audit shows 1 committed update and 1 replay record
    Examples:
      | change   |
      | payload  |
      | resource |

  Scenario: Expired keys execute again and replace the record
    Given the checklist API write audit is installed
    When I send 1 keyed checklist API write of "true" one after another
    And the keyed checklist API record has expired
    And I send 1 keyed checklist API write of "false" one after another
    Then every keyed checklist API response succeeded with identical JSON and state "false"
    And the checklist API audit shows 2 committed updates and 1 replay record

  Scenario Outline: Lost access never replays a cached result
    Given the checklist API write audit is installed
    When I send 1 keyed checklist API write of "true" one after another
    And my checklist API role is "<role>"
    And I retry the keyed checklist API write of "true"
    Then the checklist API returns <status> with code "<code>" and no cached result
    Examples:
      | role     | status | code      |
      | viewer   | 403    | forbidden |
      | stranger | 404    | not_found |

  Scenario: Replay returns the original JSON after an intervening opposite write
    Given the checklist API write audit is installed
    When I send 1 keyed checklist API write of "true" one after another
    And I send an unkeyed checklist API write of "false"
    And I retry the keyed checklist API write of "true"
    Then the retried keyed checklist API response equals the first with state "true"
    And the stored checklist API state is "false"
    And the checklist API audit shows 2 committed updates and 1 replay record

  Scenario: A failed replay record write rolls the mutation back and a retry succeeds
    Given the checklist API write audit is installed
    And the checklist API replay record write is set to fail
    When I send 1 keyed checklist API write of "true" one after another
    Then the checklist API returns 500 with code "server_error" and no write
    And the checklist API audit shows 0 committed updates and 0 replay records
    When the checklist API replay record write is repaired
    And I retry the keyed checklist API write of "true"
    Then every keyed checklist API response succeeded with identical JSON and state "true"
    And the checklist API audit shows 1 committed update and 1 replay record

  Scenario: A retry blocked behind an in-flight twin gets a retryable 409
    Given the checklist API write audit is installed
    And another request holds the checklist API key lock
    When I send 1 keyed checklist API write of "true" one after another
    Then the checklist API returns 409 with code "conflict" and no cached result
    And the checklist API audit shows 0 committed updates and 0 replay records
    When the checklist API key lock is released
    And I retry the keyed checklist API write of "true"
    Then every keyed checklist API response succeeded with identical JSON and state "true"
    And the checklist API audit shows 1 committed update and 1 replay record

  Scenario Outline: Invalid idempotency keys never write
    When I send a checklist API write with an <kind> idempotency key
    Then the checklist API returns 422 with code "validation_failed" and no write
    Examples:
      | kind      |
      | empty     |
      | oversized |

  Scenario Outline: Metadata is public and identical with or without a session
    Given I am "<audience>" for the API metadata
    When I request the API metadata
    Then the API metadata is exactly the public version, capabilities and retry window
    Examples:
      | audience  |
      | anonymous |
      | signed-in |

  Scenario: Signing out through the API ends the session for a replayed cookie
    Given I remember the signed-in browser cookies
    When I sign out through the API
    Then the sign-out API says to go to sign-in
    Given the signed-in browser cookies return
    When I sign out through the API
    Then the sign-out API refuses the replayed cookie

  Scenario: An app signs in for tokens and uses a trip and an admin endpoint with only its bearer token
    Given my account is an app admin
    When the app signs in through the API as "E2E phone"
    Then the app sign-in answers 200 with a session token, a device token and no cookie
    And the app reads and writes a trip and reads an admin endpoint with only its bearer token
    When the app signs out through the API with its bearer token
    Then the app sign-out answers 200 and sets no cookie
    And the app's bearer token is refused with 401 unauthenticated

  Scenario: An app reads metadata, signs in and edits an event, and both bodies match the OpenAPI schemas
    Given a scenario-owned event for the OpenAPI schema check
    When the app reads the API metadata before signing in
    And the app signs in through the API as "E2E phone"
    And the app edits that event through the API
    Then the app's metadata body matches the OpenAPI schema "ApiMeta" and advertises app sessions
    And the app's event body matches the OpenAPI schema "TripEvent" and shows the edit

  Scenario: An app with two-factor authentication completes both steps for a working bearer token
    Given my account is an app admin
    And my account has two-factor authentication on
    When the app signs in through the API as "E2E phone"
    Then the app sign-in answers 200 asking for a second factor with a ticket and no cookie
    When the app answers the two-factor step through the API as "E2E phone"
    Then the app sign-in answers 200 with a session token, a device token and no cookie
    And the app reads and writes a trip and reads an admin endpoint with only its bearer token

  Scenario: One two-factor challenge issues at most one session, even for two valid factors at once
    Given my account has two-factor authentication on
    When an app starts a two-factor sign-in through the API
    And the app submits an authenticator code and a recovery code for that challenge at once
    Then exactly one submission answered 200 with a session token and the other was refused as an invalid code
    And the account holds exactly one app session
    When the app submits another valid authenticator code for that completed challenge
    Then the app's second-factor attempt is refused as an invalid code
    And the account holds exactly one app session

  Scenario: A refused factor leaves the two-factor challenge usable
    Given my account has two-factor authentication on
    When an app starts a two-factor sign-in through the API
    And the app submits a wrong code for that challenge
    Then the app's second-factor attempt is refused as an invalid code
    When the app submits a valid authenticator code for that challenge
    Then the app's second-factor attempt answers 200 with a session token
    And the account holds exactly one app session
