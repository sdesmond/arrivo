@feat:route-cache-retention
Feature: Route cache retention
  A cached route is only reused for 24 hours, so maintenance deletes older rows instead of keeping
  travelers' origin coordinates forever.

  Scenario: Dynamic requests delete expired route rows and keep fresh ones
    Given I am signed in
    And I have an expired cached route and a fresh one
    When I request the dynamic trips page
    Then my expired cached route is deleted
    And my fresh cached route is kept

  Scenario Outline: Isolated PostgreSQL route cache sweep
    Given an isolated route cache table
    Then the route cache sweep verifies "<case>"
    Examples:
      | case                        |
      | cutoff                      |
      | more than one batch         |
      | row held by a writer        |
      | statement failure isolation |
