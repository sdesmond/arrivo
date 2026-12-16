@feat:auth
Feature: Authentication
  Scenario: User signs in with valid credentials
    Given I am on the sign-in page
    When I enter valid credentials
    And I submit the sign-in form
    Then I should be redirected to the trips page

  Scenario: Legacy cookie alone does not authenticate
    Given I am on the sign-in page
    And my browser holds only a legacy session cookie
    When I open a protected profile page
    Then I should be redirected to the sign-in page
    And the profile API refuses my legacy session cookie

  Scenario: User sees an error with invalid credentials
    Given I am on the sign-in page
    When I enter an incorrect password
    And I submit the sign-in form
    Then I should see a sign-in error message

  Scenario: User signs out
    Given I am signed in
    When I sign out
    Then I should be redirected to the sign-in page

  Scenario: Keyboard user can sign in
    Given I am on the sign-in page
    When I tab to the username field and type valid credentials
    And I press Enter to submit
    Then I should be redirected to the trips page

  Scenario: Account locks after repeated failed sign-ins
    Given I am on the sign-in page
    When I enter the wrong password for my account 5 times
    And I sign in to my account with the correct password
    Then I should see a sign-in lockout message

  Scenario: Parallel wrong passwords cannot exceed the sign-in failure budget
    Given I am on the sign-in page
    When ten wrong passwords for my account are posted to the password sign-in API at once
    Then no more of those passwords were checked than the failure budget allows
    And the rest were refused as locked out

  Scenario: A browser I've signed in from isn't locked out by failed attempts elsewhere
    Given I have signed in and out on this browser
    When someone enters the wrong password for my account 5 times on another browser
    And I sign in to my account with the correct password
    Then I should be redirected to the trips page

  Scenario: Keep me signed in
    Given I am on the sign-in page
    When I sign in to my account with Keep me signed in ticked
    Then I should be redirected to the trips page

  Scenario: Password sign-in creates a database session that sign-out ends
    Given I am on the sign-in page
    When I sign in to my account with Keep me signed in ticked
    Then I should be redirected to the trips page
    And my browser holds a database session
    And that session works on a page and the API
    When I sign out
    Then I should be redirected to the sign-in page
    And the session cookie I held is refused by the API
