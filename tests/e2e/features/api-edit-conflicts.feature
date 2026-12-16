@feat:api-edit-conflicts
Feature: Refusing stale edits across the trip
  Background:
    Given a scenario-owned checklist API item
    And my checklist API role is "manager"

  Scenario Outline: A stale edit and a stale delete of a <resource> change nothing
    Given a "<resource>" for the edit conflict API
    When a client reads its version
    And another client changes it to "Other client change"
    And I edit it to "Stale edit" with the version the client read
    Then the edit conflict API returns 412 with code "version_mismatch"
    And its text is "Other client change"
    When I send an edit that changes nothing with the version the client read
    Then the edit conflict API returns 412 with code "version_mismatch"
    When I delete it with the version the client read
    Then the edit conflict API returns 412 with code "version_mismatch"
    And it still exists
    When a client reads its version
    And I edit it to "Fresh edit" with the version the client read
    Then the edit conflict API returns 200
    And its text is "Fresh edit"
    When a client reads its version
    And I delete it with the version the client read
    Then the edit conflict API returns 204
    And it no longer exists
    When I delete it again with the version "1"
    Then the edit conflict API returns 204

    Examples:
      | resource       |
      | trip           |
      | day            |
      | day-note       |
      | checklist      |
      | checklist-item |
      | trip-note      |
      | reservation    |
      | expense        |
      | document       |
      | packing-list   |
      | packing-item   |

  Scenario: An edit without If-Match still saves
    Given a "trip" for the edit conflict API
    When I edit it to "Saved without a header" without an If-Match header
    Then the edit conflict API returns 200
    And its text is "Saved without a header"

  Scenario: A trip date change makes an older copy of a moved event stale
    Given a client holds the "API untouched event" event of the trip
    When the trip is shortened to its first day, keeping events unscheduled
    And I rename the held event with the version the client read
    Then the edit conflict API returns 412 with code "version_mismatch"
    And the held event is unscheduled and not renamed
