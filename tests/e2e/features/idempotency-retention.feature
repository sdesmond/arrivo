@feat:idempotency-retention
Feature: Idempotency key retention
  Replay records only matter while a retry can still arrive, so maintenance deletes them once they are
  older than the retention window.

  Scenario: Dynamic requests delete expired replay records and keep live ones
    Given I am signed in
    And I have an expired replay record and a live one
    When I request the dynamic trips page
    Then my expired replay record is deleted
    And my live replay record is kept

  Scenario: App-only traffic deletes expired replay records
    Given I am signed in
    And I have an expired replay record and a live one
    And an app holds only a bearer token for my account and trip
    When the app requests its trip with its bearer token
    Then my expired replay record is deleted
    And my live replay record is kept

  Scenario: A keyed write retried 29 days later replays the stored response
    Given an app holds only a bearer token for my account and trip
    When the app sends a keyed create of a trip note
    And that replay record is 29 days old
    And the app retries the same keyed create
    Then the retry returns the stored response and leaves the record untouched

  Scenario: A keyed write retried 31 days later runs again
    Given an app holds only a bearer token for my account and trip
    When the app sends a keyed create of a trip note
    And that replay record is 31 days old
    And the app retries the same keyed create
    Then the retry runs again and replaces the record

  Scenario Outline: A create reusing an id deleted <age> days ago
    Given an app holds only a bearer token for my account and trip
    When the app sends a keyed create of a trip note
    And the app deletes that trip note
    And that deletion record is <age> days old
    And the app creates the trip note with the same id again
    Then <outcome>

    Examples:
      | age | outcome                                 |
      | 29  | the create is refused with 409 conflict |
      | 31  | the create succeeds                     |

  Scenario Outline: Isolated PostgreSQL replay record sweep
    Given an isolated idempotency key table
    Then the replay record sweep verifies "<case>"
    Examples:
      | case                        |
      | cutoff                      |
      | more than one batch         |
      | row held by a writer        |
      | statement failure isolation |
