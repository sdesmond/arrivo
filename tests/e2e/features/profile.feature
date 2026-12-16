@feat:profile
Feature: User profile page

  Scenario: Migrated profile changes persist exclusively through v1
    Given I am on the profile page
    And I track profile mutation requests
    When I update my name to "Migration Profile"
    And I save my Account details
    And I upload a profile photo
    And I navigate to the Traveler section
    And I enter passport number "MIGRATION-01" and known traveler number "900001234"
    And I save my travel documents
    And I add the loyalty number "MIG-1234" for "Migration Air"
    And I add a wishlist destination named "Oslo"
    And I navigate to the Companions section
    And I add a companion named "Migration Companion"
    And I expand the companion "Migration Companion"
    And I set the companion age to 41 and save
    And I reload the page
    Then my name "Migration Profile" should appear in the sidebar
    And my profile photo should be shown on the profile page
    When I navigate to the Traveler section
    Then my travel document fields should show "MIGRATION-01" and "900001234"
    And the Traveler section should show "MIG-1234"
    And the Traveler section should show "Oslo"
    When I navigate to the Companions section
    And I expand the companion "Migration Companion"
    Then the companion age should be "41"
    When I remove the companion "Migration Companion"
    And I navigate to the Traveler section
    And I remove the loyalty number for "Migration Air"
    And I remove the wishlist destination "Oslo"
    And I navigate to the Account section
    And I remove my profile photo
    And I reload the page
    Then my initials should be shown instead of a profile photo
    When I navigate to the Traveler section
    Then the Traveler section should show "TA-123456"
    And the Traveler section should not show "MIG-1234"
    And the Traveler section should not show "Oslo"
    When I navigate to the Companions section
    Then I should see the companion "Alex Companion"
    And the companion "Migration Companion" should not be visible
    And the migrated profile requests should use only their expected v1 mutations

  Scenario: Navigate to profile from sidebar
    Given I am signed in
    When I click the user area in the sidebar
    Then I should be on the profile page

  Scenario: Update display name
    Given I am on the profile page
    When I navigate to the Account section
    And I update my name to "E2E Profile User"
    And I save my Account details
    And I reload the page
    Then my name "E2E Profile User" should appear in the sidebar

  Scenario: Upload a profile photo
    Given I am on the profile page
    When I navigate to the Account section
    And I upload a profile photo
    Then my profile photo should be shown on the profile page
    And the sidebar should show my profile photo
    And hovering my profile photo should reveal its "Replace photo" control
    When I reload the page
    Then the sidebar should show my profile photo

  Scenario: Remove a profile photo
    Given I am on the profile page
    When I navigate to the Account section
    And I upload a profile photo
    And I remove my profile photo
    Then my initials should be shown instead of a profile photo
    And the removed profile photo file should no longer be served
    When I reload the page
    Then the sidebar should not show a profile photo

  Scenario: Change username and sign in with the new one
    Given I am on the profile page
    When I navigate to the Account section
    And I change my username to a new one and save
    Then the sidebar should show my new username
    When I sign out
    Then I can sign in with my new username

  Scenario: Update preferences
    Given I am on the profile page
    When I navigate to the Preferences section
    And I set currency to "EUR"
    And I save the Preferences section
    Then the currency preference should persist after reload

  Scenario: Account section is shown by default
    Given I am on the profile page
    Then the Account section should be active
    And the Account content should be visible

  Scenario: Switching to Traveler section shows loyalty, passport, and wishlist
    Given I am on the profile page
    When I navigate to the Traveler section
    Then the Traveler content should be visible
    And the Account content should not be visible

  Scenario: Getting Around preference persists across reload
    Given I am on the profile page
    When I navigate to the Preferences section
    And I set the default transit mode to "Walk"
    And I set the walk threshold to "200 ft"
    And I save the Preferences section
    Then the transit mode should show "Walk"
    And the walk threshold should show "200 ft"
    When I reload the page
    And I navigate to the Preferences section
    Then the transit mode should show "Walk"
    And the walk threshold should show "200 ft"

  Scenario: The highest warning threshold saves with a higher danger threshold
    Given I am on the profile page
    When I navigate to the Preferences section
    And I choose the highest budget warning threshold
    And I save the Preferences section
    And I reload the page
    And I navigate to the Preferences section
    Then the budget thresholds should be "90%" warning and "100%" danger

  Scenario: Font size preference persists across reload
    Given I am on the profile page
    When I navigate to the Appearance section
    And I select "Large" as the font size
    Then the font size select should show "Large"
    When I reload the page
    And I navigate to the Appearance section
    Then the font size select should show "Large"

  Scenario Outline: Font sizes start at the former Medium size
    Given I am on the profile page
    When I navigate to the Appearance section
    And I select "<size>" as the font size
    Then the font size should use <pixels> pixels with scale "<scale>"
    When I reload the page
    And I navigate to the Appearance section
    Then the font size select should show "<size>"
    And the font size should use <pixels> pixels with scale "<scale>"

    Examples:
      | size   | pixels | scale |
      | Small  | 16     | 1     |
      | Medium | 18     | 1.125 |
      | Large  | 20     | 1.25  |

  Scenario: Dirty-state warning appears when navigating away with unsaved changes
    Given I am on the profile page
    When I navigate to the Account section
    And I type in the name field
    And I accept the unsaved-changes dialog when switching to the Preferences section
    Then I should be on the Preferences section

  Scenario: An edit typed while the name saves still blocks leaving
    Given I am on the profile page
    When I navigate to the Account section
    And I update my name to "Saving Name"
    And I save my Account details while typing more in the name field
    Then leaving the Account section for Traveler should ask to confirm
    And I should still be on the Account section

  Scenario: No dirty-state warning after discarding changes and returning to section
    Given I am on the profile page
    When I navigate to the Account section
    And I type in the name field
    And I accept the unsaved-changes dialog when switching to the Traveler section
    And I navigate to the Account section
    Then switching to the Traveler section should not show a warning

  Scenario: Copying a loyalty number confirms with a toast
    Given I am on the profile page
    When I navigate to the Traveler section
    Then I should see the loyalty number "TA-123456"
    When I click the copy button for the loyalty number
    Then I see the copied to clipboard toast

  Scenario: Adding and removing a loyalty number persists across a reload
    Given I am on the profile page
    When I navigate to the Traveler section
    And I add the loyalty number "SM-9001" for "SkyMiles"
    And I reload the profile page on the Traveler section
    Then the Traveler section should show "SM-9001"
    When I remove the loyalty number for "SkyMiles"
    And I reload the profile page on the Traveler section
    Then the Traveler section should not show "SM-9001"
    And the Traveler section should show "TA-123456"

  Scenario: Adding and removing a wishlist destination persists across a reload
    Given I am on the profile page
    When I navigate to the Traveler section
    And I add a wishlist destination named "Lisbon"
    And I reload the profile page on the Traveler section
    Then the Traveler section should show "Lisbon"
    When I remove the wishlist destination "Lisbon"
    And I reload the profile page on the Traveler section
    Then the Traveler section should not show "Lisbon"

  Scenario Outline: Profile icon controls have usable targets on desktop and mobile
    Given I am on the profile page
    When I use a profile viewport width of <width> pixels
    And I navigate to the Traveler section
    And I add a wishlist destination named "Kyoto"
    Then Traveler icon controls should be at least 44 pixels and fit within the viewport
    When I navigate to the Companions section
    Then Companion icon controls should be at least 44 pixels and fit within the viewport
    When I expand the companion "Alex Companion"
    Then Companion icon controls should be at least 44 pixels and fit within the viewport

    Examples:
      | width |
      | 1280  |
      | 375   |

  Scenario Outline: Copy populated passport and known traveler numbers without save success messages
    Given I am on the profile page
    When I use a profile viewport width of <width> pixels
    When I navigate to the Traveler section
    Then document number copy buttons should be hidden
    When I enter passport number "AB123456" and known traveler number "123456789"
    Then I can copy passport number "AB123456" and known traveler number "123456789"
    When I save my travel documents
    Then no inline save success message should appear
    When I reload the page
    And I navigate to the Traveler section
    Then I can copy passport number "AB123456" and known traveler number "123456789"
    When I navigate to the Companions section
    And I expand the companion "Alex Companion"
    Then document number copy buttons should be hidden
    When I enter passport number "CD987654" and known traveler number "987654321"
    Then I can copy passport number "CD987654" and known traveler number "987654321"

    Examples:
      | width |
      | 1280  |
      | 375   |

  Scenario: Companions tab shows seeded companion
    Given I am on the profile page
    When I navigate to the Companions section
    Then I should see the companion "Alex Companion"

  Scenario: Add a new companion
    Given I am on the profile page
    When I navigate to the Companions section
    And I add a companion named "Jordan Travel"
    Then I should see the companion "Jordan Travel"
    When I reload the profile page on the Companions section
    Then I should see the companion "Jordan Travel"

  Scenario: Delete a companion
    Given I am on the profile page
    When I navigate to the Companions section
    And I remove the companion "Alex Companion"
    Then the companion "Alex Companion" should not be visible
    When I reload the profile page on the Companions section
    Then the companion "Alex Companion" should not be visible

  Scenario: Clear one companion field and preserve the others
    Given I am on the profile page
    When I navigate to the Companions section
    And I expand the companion "Alex Companion"
    Then the companion age should be "30"
    When I clear the companion age and save
    And I reload the profile page on the Companions section
    And I expand the companion "Alex Companion"
    Then the companion age should be empty and nationality should be "Canadian"

  Scenario: Changing my password signs out my other sessions
    Given I am on the profile page
    And I am also signed in on a second device
    When I navigate to the Account section
    And I change my password to "new-password-123"
    Then I should be redirected to the sign-in page
    And I should see the sign-in notice "Password changed"
    And my second device should be signed out

  Scenario: Sign out all devices
    Given I am on the profile page
    And I am also signed in on a second device
    When I open the Security section
    And I sign out all devices
    Then I should be redirected to the sign-in page
    And I should see the sign-in notice "Signed out on all devices"
    And my second device should be signed out

  Scenario: Signing out another browser signs it out
    Given I am on the profile page
    And I am also signed in on a second device
    When I open the Security section
    And I sign out my other browser
    Then my second device should be signed out

  Scenario: An app session shows in the list and can be signed out
    Given I am on the profile page
    And an app is also signed in through the API as "Arrivo iPhone"
    When I open the Security section
    Then my session list shows "Arrivo iPhone" as an app
    When I sign out the app "Arrivo iPhone"
    Then the app "Arrivo iPhone" should be signed out

  Scenario: Deleting my account needs my current password
    Given I am on the profile page
    When I navigate to the Account section
    And I open the delete account dialog
    And I try to delete my account with the password "not-my-password"
    Then the delete account dialog should say the password is incorrect
    And my account should still exist

  Scenario: Deleting my account hands a shared trip to the collaborator I pick
    Given I own the shared trip "Handoff Lisbon Escape" with editor "Bo Nilsen" and viewer "Ada Lovelace"
    And I have a pending invite out on my shared trip
    And I am on the profile page
    When I navigate to the Account section
    And I open the delete account dialog
    And I choose "Transfer to Ada Lovelace · viewer" for "Handoff Lisbon Escape"
    And I confirm deleting my account
    Then I should be redirected to the sign-in page
    And "Ada Lovelace" should own my shared trip as its manager
    And my shared trip should have no pending invites

  Scenario: Deleting my account can delete a shared trip on purpose
    Given I own the shared trip "Handoff Kyoto Adventure" with editor "Grace Hopper" and viewer "Marie Curie"
    And I am on the profile page
    When I navigate to the Account section
    And I open the delete account dialog
    And I choose "Delete this trip" for "Handoff Kyoto Adventure"
    And I confirm deleting my account
    Then I should be redirected to the sign-in page
    And my shared trip should no longer exist
