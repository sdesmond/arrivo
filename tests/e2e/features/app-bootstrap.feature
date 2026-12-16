@feat:app-bootstrap
Feature: First-run admin setup
  Only this feature mutates the singleton app state, so its scenarios never race another file.

  Scenario: The first admin setup on a fresh app becomes the admin and signs back in
    Given the app has not been set up yet
    And I am on the admin setup page
    Then I see the admin setup welcome
    And Username is focused
    When I sign up with a new username
    Then I should be redirected to the trips page
    And my browser holds a database session for the first app admin
    And my new account is the app admin
    And the account creation is recorded once in Activity for my new account
    When I open the shared account menu
    And I choose Manage app
    Then I see the Overview app management shell
    And I can sign out and sign back in with my new username

  Scenario: The first admin setup on a fresh app reaches Manage app from the mobile Profile tab
    Given the app has not been set up yet
    And I use a mobile account viewport
    And I am on the admin setup page
    Then I see the admin setup welcome
    And Username is focused
    When I sign up with a new username
    Then I should be redirected to the trips page
    And my new account is the app admin
    When I open the shared account menu
    Then the account menu includes app management
    And the Profile tab has not navigated
    When I choose Manage app
    Then I see the Overview app management shell
    And I can sign out and sign back in with my new username

  Scenario Outline: Fresh entry resolves to welcome setup
    Given the app has not been set up yet
    When I open bootstrap entry "<path>"
    Then I see the admin setup welcome

    Examples:
      | path     |
      | /        |
      | /trips   |
      | /sign-in |
      | /sign-up |
      | /setup   |

  Scenario Outline: Initialized entry redirects to sign in
    Given the app is already set up
    When I open bootstrap entry "<path>"
    Then I see the sign-in screen

    Examples:
      | path     |
      | /setup   |
      | /sign-up |
      | /sign-in |

  Scenario: A stale open setup form refuses account creation
    Given the app has not been set up yet
    And I am on the admin setup page
    And the app is already set up
    When I sign up with a new username
    Then I should be told setup is already complete
    And no account was created for that username
    And no account creation was recorded in Activity for that username

  Scenario: A second setup after the first is refused and creates no account
    Given the app has not been set up yet
    And I am on the admin setup page
    When I sign up with a new username
    Then I should be redirected to the trips page
    When a second admin setup is posted
    Then the second setup is refused as already complete
    And no account exists for the second setup

  Scenario: A setup refused for its client or origin creates nothing, and a same-origin setup still works
    Given the app has not been set up yet
    And I am on the admin setup page
    When an app-client admin setup is posted
    Then the setup is refused as a client mismatch
    And no account exists for that setup
    When a cross-site admin setup is posted
    Then the setup is refused as forbidden
    And no account exists for that setup
    And setup remains open after reload
    When I sign up with a new username
    Then I should be redirected to the trips page
    And my new account is the app admin

  Scenario: Setup refuses a username that is already taken
    Given the app has not been set up yet
    And I am on the admin setup page
    When I sign up with the username of an existing account
    Then I should see that the username is taken

  Scenario: A setup name with a null character is refused
    Given the app has not been set up yet
    And I am on the admin setup page
    When I submit admin setup with "name" set to "Ada\0Lovelace"
    Then I see setup error "Text must not contain a null character."
    And no account was created for that username
    And setup remains open after reload

  Scenario Outline: Invalid setup is rejected on server and app stays fresh
    Given the app has not been set up yet
    And I am on the admin setup page
    When I submit admin setup with "<field>" set to "<value>"
    Then I see setup error "<error>"
    And no account was created for that username
    And no account creation was recorded in Activity for that username
    And setup remains open after reload

    Examples:
      | field           | value     | error                                  |
      | confirmPassword | different | Passwords do not match.                |
      | confirmPassword |           | Confirm your password.                 |
      | password        |           | Password must be 8 to 20 characters. |
      | password        | short     | Password must be 8 to 20 characters. |
      | name            |           | Name is required.                      |
      | username        | bad@email | Use letters, numbers, dots, dashes or underscores, starting with a letter or number. |
