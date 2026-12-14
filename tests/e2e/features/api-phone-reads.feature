@feat:api-phone-reads
Feature: Reads a phone needs that only pages had
  Scenario: Invitations lists only the caller's unexpired pending invitations
    Given a signed-in user for the phone reads API
    And the user has pending and expired invitations and a stranger has one
    When I read "/api/v1/invitations" through the phone reads API
    Then the phone reads API answered 200 with no-store
    And the invitations are exactly the caller's pending ones

  Scenario: MFA status is off by default and reports codes once on
    Given a signed-in user for the phone reads API
    When I read "/api/v1/me/mfa" through the phone reads API
    Then the MFA status is off with no recovery codes
    When two-factor is on with 2 unused and 1 used recovery codes
    And I read "/api/v1/me/mfa" through the phone reads API
    Then the MFA status is on with 2 recovery codes remaining

  Scenario: Expenses cover owned trips in range and never a viewer's trip
    Given a signed-in user for the phone reads API
    And the user owns a trip with an expense and views another trip with an expense
    When I read the expenses for the trip's own dates through the phone reads API
    Then the phone reads API answered 200 with no-store
    And only the owned trip and its expense are returned

  Scenario: Expenses outside every trip's dates return nothing
    Given a signed-in user for the phone reads API
    And the user owns a trip with an expense and views another trip with an expense
    When I read "/api/v1/expenses?startDate=1999-01-01&endDate=1999-01-02" through the phone reads API
    Then no trips or expenses are returned

  Scenario Outline: A bad expense range is refused
    Given a signed-in user for the phone reads API
    When I read "<path>" through the phone reads API
    Then the phone reads API answered 422 with code "validation_failed"
    Examples:
      | path                                                  |
      | /api/v1/expenses                                      |
      | /api/v1/expenses?startDate=2026-01-01                 |
      | /api/v1/expenses?startDate=2026-1-1&endDate=2026-2-2  |
      | /api/v1/expenses?startDate=2026-12-31&endDate=2026-01-01 |

  Scenario Outline: Signed-out callers are refused
    Given a signed-in user for the phone reads API
    And I am signed out for the phone reads API
    When I read "<path>" through the phone reads API
    Then the phone reads API answered 401 with code "unauthenticated"
    Examples:
      | path                                                       |
      | /api/v1/invitations                                        |
      | /api/v1/me/mfa                                             |
      | /api/v1/expenses?startDate=2026-01-01&endDate=2026-12-31   |
