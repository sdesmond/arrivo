@feat:route-cache-retention
Feature: Route cache retention
  Cached routes hold coordinates, including where a traveler asked from, so maintenance deletes them
  once they are too old to be reused.

  Scenario: Dynamic requests delete expired cached routes and keep fresh ones
    Given I am signed in
    And the route cache holds an expired route and a fresh one
    When I request the dynamic trips page
    Then the expired cached route is deleted
    And the fresh cached route is kept

  Scenario Outline: Isolated PostgreSQL route cache sweep
    Given an isolated route cache table
    Then the route cache sweep verifies "<case>"
    Examples:
      | case                        |
      | cutoff                      |
      | more than one batch         |
      | row held by a writer        |
      | statement failure isolation |
