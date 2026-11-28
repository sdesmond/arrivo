@feat:day-route-strip
Feature: Day route strip
  Background:
    Given I am signed in

  Scenario: A day without multiple located items has no route strip
    Given I have an existing trip with days
    And I am on the trip detail page
    Then no day route strip is visible

  @trip-with-located-events
  Scenario: A day with two or more located items shows a route strip
    Given I am watching day route summary requests
    And I have an existing trip with days
    Then a versioned day route summary query succeeds without an idempotency key
    And the day route strip renders the returned summary

  Scenario: The day summary API scopes event IDs to the requested trip
    Then the day summary API rejects missing and foreign trip events
