@feat:api-row-version
Feature: Row versions on trip content
  Background:
    Given a scenario-owned checklist API item

  Scenario: A content edit raises the event version by one and a no-op write does not
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    Then the trip snapshot lists the event "API dinner" at version 1
    When I patch the "scheduled" event through the event API with:
      """
      { "name": "Renamed dinner" }
      """
    Then the event API returns 200
    And the trip snapshot lists the event "Renamed dinner" at version 2
    When I patch the "scheduled" event through the event API with:
      """
      { "name": "Renamed dinner" }
      """
    Then the event API returns 200
    And the trip snapshot lists the event "Renamed dinner" at version 2

  Scenario: Reordering a day leaves every row version unchanged
    Given the mixed day for the day order API
    And my checklist API role is "editor"
    And I remember the stored row versions of the trip
    When I PUT the reversed day order
    Then the day order API returns 200
    And no stored row version of the trip has changed

  Scenario: Reordering packing items leaves every row version unchanged
    Given scenario-owned packing items for the packing order API
    And my checklist API role is "editor"
    And I remember the stored row versions of the trip
    When I PUT the reversed packing order
    Then the packing order API returns 200
    And no stored row version of the trip has changed

  Scenario: A checklist item versions itself and leaves its checklist alone
    Given my checklist API role is "editor"
    When I patch the checklist item content, checked state and an empty body
    Then the checklist item API item is at version 3 and its checklist at version 1

  Scenario: Clearing the trip dates raises the trip and each day it changes
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    And I remember the stored row versions of the trip
    When I clear the trip dates through the API
    Then the trip date API returns 200
    And the stored trip and each of its days rose by one version

  Scenario: The cover saved after creating a trip does not count as an edit
    Given a new trip id and name for the create trip API
    When I create the trip through the API with keys "first" and "first"
    Then the created trip is still at version 1 after its cover was saved

  Scenario: Converting expenses raises only the converted expense
    Given my checklist API role is "editor"
    And a USD expense exists for trip currency conversion
    And the trip currency is set to EUR for recalculation
    And I remember the stored row versions of the trip
    When I POST expense recalculation with a key
    Then exactly 1 stored rows rose by one version, all in "expenses"

  Scenario: A reservation that extends the trip raises the trip
    Given my checklist API role is "editor"
    And I remember the stored row versions of the trip
    When I POST a reservation that ends after the trip does
    Then exactly 1 stored rows rose by one version, all in "trips"

  Scenario: Removing a packing section raises the items it ungroups
    Given a packing section with two items and one ungrouped item
    And my checklist API role is "editor"
    And I remember the stored row versions of the trip
    When I remove the packing section and ungroup its items
    Then exactly 2 stored rows rose by one version, all in "packing_items"

  Scenario: Transferring ownership raises the trip once
    Given an isolated app with an admin and members "owner,heir"
    And owner owns trip kept
    And heir is editor on trip kept
    And owner chooses to transfer trip kept to heir
    Then trip kept is at version 1
    When owner deletes their account with the chosen outcomes
    Then trip kept is owned by heir
    And trip kept is at version 2
