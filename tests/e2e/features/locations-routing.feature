@feat:locations-routing
Feature: Locations and routing through the API

  Scenario: A searched event location, a map cover and the next event distance work together
    Given my active trip has a started stop and an upcoming stop without a location
    And I am watching for legacy location and routing requests
    And I am watching schedule conflict requests
    And I am signed in
    When I open my active trip
    And I open the first day
    And I set the event location for "Museum" using the first lookup suggestion
    Then a versioned schedule conflict query returns one conflict without an idempotency key
    And the day shows the cached drive and one tight connection
    And the "Museum" row shows a schedule conflict icon
    When I open the cover picker from the cover options menu
    And I select the Paris map from the cover search
    Then the Paris map cover persists after reload
    And the event "Museum" should show location "Paris, France"
    And the day shows the cached drive and one tight connection
    And the "Museum" row shows a schedule conflict icon
    And the dashboard shows the cached distance to "Museum"
    And the dashboard still shows the cached distance to "Museum" after reload
    And no legacy location or routing request was made

  Scenario: A failed routing query field is 422 and malformed JSON is 400
    Given my active trip has a started stop and an upcoming stop without a location
    And I am signed in
    When I open my active trip
    And I post a routing distance query with an unknown field
    Then the routing query answered 422 with code "validation_failed"
    When I post a routing distance query with malformed JSON
    Then the routing query answered 400 with code "bad_request"

