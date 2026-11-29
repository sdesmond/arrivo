@feat:trip-cover-overflow
Feature: Trip cover overflow menu

  Background:
    Given I am signed in

  Scenario: User searches cover images through GET, selects a cover and views attribution info
    Given I have an existing trip with a photo destination
    When I open the cover options menu
    And I choose the first stub cover photo
    Then the selected stub cover persists after reload
    When I open the cover options menu
    And I open the cover attribution dialog
    Then the cover attribution dialog shows the stub photographer

  Scenario: User searches Paris through the location GETs and saves its map cover
    Given I have an existing trip
    When I open the cover picker from the cover options menu
    And I select the Paris map from the cover search
    Then the Paris map cover persists after reload

  Scenario: User removes a photo cover and menu items update
    Given I have an existing trip with a photo destination
    And I already selected the first stub cover photo
    When I open the cover options menu
    And I remove the current cover photo
    And I open the cover options menu
    Then the cover options menu hides remove and info actions
    When I reload the trip detail page
    And I open the cover options menu
    Then the cover options menu hides remove and info actions

  Scenario: User uploads a custom photo cover from overflow and it persists
    Given I have an existing trip
    When I open the cover picker from the cover options menu
    And I upload a new cover image from the picker
    Then the uploaded cover image persists after reloading the page

  Scenario: User sees an error for unsupported cover upload type
    Given I have an existing trip
    When I open the cover picker from the cover options menu
    And I try to upload an invalid cover file from the picker
    Then I see the cover upload error "Unsupported cover image type. Choose JPG, PNG, WEBP, HEIC, GIF, or AVIF."
    And the cover picker remains open

  Scenario: User opens the cover picker from the cover options menu
    Given I have an existing trip
    When I open the cover picker from the cover options menu
    Then the cover picker defaults to the Custom tab

  Scenario: Edit sheet contains no cover image controls
    Given I have an existing trip
    When I open the trip edit sheet
    Then I see no cover image editing controls
