@feat:schedule-conflict
Feature: Schedule conflict detection
  Background:
    Given I am signed in

  @trip-with-schedule-conflict
  Scenario: Two adjacent timed Located Items with too little travel time show a conflict
    Given I am watching schedule conflict requests
    And I have an existing trip with days
    And I am on the trip detail page
    Then a versioned schedule conflict query returns one conflict without an idempotency key
    And the schedule conflict badge is visible
    And the "Museum" row shows a schedule conflict icon

  @trip-with-schedule-conflict-and-reservation
  Scenario: A reservation on the same day does not hide a schedule conflict
    Given I am watching schedule conflict requests
    And I have an existing trip with days
    And I am on the trip detail page
    Then the linked reservation "Check-in — Torel Avantgarde" is on the itinerary
    And a versioned schedule conflict query returns one conflict without an idempotency key
    And the schedule conflict badge is visible
    And the "Museum" row shows a schedule conflict icon

  @trip-with-schedule-conflict
  Scenario: Clicking the day-level conflict button focuses the first conflicting row
    Given I have an existing trip with days
    And I am on the trip detail page
    When I click the day-level schedule conflict button
    Then the URL gains a focus param

  @trip-without-schedule-conflict
  Scenario: Two adjacent timed Located Items with plenty of travel time show no conflict
    Given I am watching schedule conflict requests
    And I have an existing trip with days
    And I am on the trip detail page
    Then a versioned schedule conflict query returns no conflicts without an idempotency key
    And the schedule conflict badge is not visible
    And the "Museum" row shows no schedule conflict icon

  @trip-with-freeform-between-located-items
  Scenario: A Freeform Item between two Located Items never shows a conflict icon itself
    Given I have an existing trip with days
    And I am on the trip detail page
    Then the schedule conflict badge is visible
    And the "Pack snacks" row shows no schedule conflict icon

  Scenario: The schedule conflicts API scopes event IDs to the requested trip
    Then the schedule conflicts API rejects missing and foreign trip events
