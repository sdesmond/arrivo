@feat:api-admin
Feature: Admin API
  Scenario: A signed-in non-admin is forbidden from an Overview metric and still cannot open /admin
    Given I am signed in as a non-admin for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 403 with code "forbidden"
    And the admin API error names no required role
    When I request app management at "/admin"
    Then app management is not found

  Scenario: A signed-out caller is unauthenticated
    Given I am signed in as a non-admin for the admin API
    And I am signed out for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 401 with code "unauthenticated"

  Scenario: An admin reads a metric and an unknown metric is not found
    Given I am signed in as an admin for the admin API
    When I read the "users" Overview metric through the admin API
    Then the admin API answered 200 with an ok number metric
    When I read the "bogus" Overview metric through the admin API
    Then the admin API answered 404 with code "not_found"
