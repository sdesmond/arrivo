@feat:api-trips
Feature: Trips, currency, dates and reservations API
  Background:
    Given a scenario-owned checklist API item

  Scenario: Reservation item GET and PATCH honor the actor's role and persist a cleared end
    Given a reservation with a document and expense for API visibility
    And my reservation API role is "viewer"
    When I attempt to clear the reservation end via the API
    Then the reservation API rejects the clear as forbidden
    And the reservation item GET shows the original end and hides the expense
    Given my reservation API role is "editor"
    Then the reservation item GET shows the original end and linked expense
    When I attempt to clear the reservation end via the API
    Then the reservation API accepts the clear
    And the reservation item GET omits the cleared end and shows the linked expense

  Scenario Outline: Trip metadata PATCH enforces access
    Given my checklist API role is "<role>"
    When I PATCH trip metadata to "API renamed"
    Then the trip metadata API returns <status> and stores "<stored>"
    Examples:
      | role     | status | stored      |
      | editor   | 200    | API renamed |
      | viewer   | 403    | original    |
      | stranger | 404    | original    |

  Scenario Outline: Trip metadata replay rechecks access
    Given my checklist API role is "editor"
    When I commit keyed trip metadata
    And my checklist API role is "<role>"
    And I replay keyed trip metadata
    Then the trip metadata API returns <status> and stores "Keyed name"
    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Trip currency conversion persists with metadata
    Given my checklist API role is "editor"
    And a USD expense exists for trip currency conversion
    When I PATCH trip currency to EUR with conversion
    Then trip currency conversion is committed

  Scenario: Trip currency conversion rolls back when the transaction fails
    Given my checklist API role is "editor"
    And a USD expense exists for trip currency conversion
    And the checklist API replay record write is set to fail
    When I PATCH trip currency to EUR with conversion using the failing key
    Then trip currency conversion is rolled back

  Scenario: Saving an unconverted expense again retries the conversion
    Given my checklist API role is "editor"
    And a EUR expense without a conversion exists in a USD trip
    When I save that expense again without changing it
    Then the expense is converted to USD

  Scenario: Recalculation and currency PATCH persist identical mixed conversions
    When I recalculate and PATCH equivalent mixed-currency trips
    Then both trips have identical trip conversion fields

  Scenario: Expense recalculation rolls back if replay recording fails
    Given my checklist API role is "editor"
    And a USD expense exists for trip currency conversion
    And the trip currency is set to EUR for recalculation
    And the checklist API replay record write is set to fail
    When I POST expense recalculation with the failing key
    Then expense recalculation is rolled back

  Scenario: Expense recalculation replay rechecks access
    Given my checklist API role is "editor"
    And a USD expense exists for trip currency conversion
    And the trip currency is set to EUR for recalculation
    When I POST expense recalculation with a key
    And my checklist API role is "viewer"
    And I POST expense recalculation with a key
    Then expense recalculation replay is denied

  Scenario: Trip date PATCH previews removed content without writing
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    Then the trip date API asks for confirmation naming the final-day event
    And the trip still has its original dates, name, event and file

  Scenario: Trip date PATCH deletes removed events and queues their documents
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 1 and a new name
    And I PATCH the trip to end on day 1 resolving with "delete-events"
    Then the trip date API returns 200
    And the final-day event and its stored file are deleted and the trip ends on its first day

  Scenario: Trip date PATCH keeps removed events as unscheduled
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    And I PATCH the trip to end on day 2 resolving with "keep-as-unscheduled"
    Then the trip date API returns 200
    And the final-day event is kept unscheduled with its file

  Scenario: Guarded trip date PATCH refuses unseen content and accepts listed content
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 1 listing "unseen" removals
    Then the trip date API returns 409 with code "conflict"
    And the trip still has its original dates, name, event and file
    When I PATCH the trip to end on day 1 listing "seen" removals
    Then the trip date API returns 200
    And the final-day event and its stored file are deleted and the trip ends on its first day

  Scenario: Trip date PATCH rejects a stale confirmation
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    And the final-day event is renamed before the confirmation is applied
    And I PATCH the trip to end on day 2 resolving with "delete-events"
    Then the trip date API returns 409 with code "conflict"
    And the trip still has its original dates, name, event and file

  Scenario: Trip date PATCH rejects a resolution without its confirmation
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 with a resolution but no confirmation
    Then the trip date API returns 422 with code "validation_failed"
    And the trip still has its original dates, name, event and file

  Scenario Outline: Trip date PATCH rejects an inapplicable confirmation
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    And I PATCH the trip with the confirmation using "<case>"
    Then the trip date API returns <status> with code "<code>"
    And the trip still has its original dates, name, event and file

    Examples:
      | case            | status | code              |
      | no resolution   | 422    | validation_failed |
      | unchanged dates | 409    | conflict          |
      | clear dates     | 409    | conflict          |

  Scenario: Trip date PATCH clears the dates and keeps the days
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I clear the trip dates through the API
    Then the trip date API returns 200
    And the trip has no dates and still has its three days

  Scenario: Trip date PATCH counts the reservation files it removes and deletes them on confirmation
    Given a final-day event with a stored document for the trip date API
    And a final-day reservation with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    Then the trip date API confirmation counts 1 reservation file
    When I PATCH the trip to end on day 2 resolving with "delete-events"
    Then the trip date API returns 200
    And the final-day reservation and its stored file are deleted

  Scenario: Trip date PATCH rejects an end date before the start date
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip dates in reverse order
    Then the trip date API returns 422 with code "validation_failed"
    And the trip still has its original dates, name, event and file

  Scenario: A note removed by a trip date change cannot be recreated by a late retry
    Given a final-day event with a stored document for the trip date API
    And a final-day note for the trip date API
    And my checklist API role is "editor"
    When I PATCH the trip to end on day 2 and a new name
    And I PATCH the trip to end on day 2 resolving with "delete-events"
    Then the trip date API returns 200
    And recreating the removed final-day note returns 409 and stores nothing

  Scenario: Dating a dateless trip confirms and removes its overflow days by label
    Given a dateless trip with an event on day 2 for the trip date API
    And my checklist API role is "editor"
    When I PATCH the dateless trip to a single date
    Then the trip date API asks for confirmation naming removed days "Day 2, Day 3"
    When I PATCH the dateless trip to a single date resolving with "delete-events"
    Then the trip date API returns 200
    And the dateless trip now has one dated day and no day 2 event

  Scenario Outline: Trip date PATCH enforces access
    Given a final-day event with a stored document for the trip date API
    And my checklist API role is "<role>"
    When I PATCH the trip to end on day 2 and a new name
    Then the trip date API returns <status>
    And the trip still has its original dates, name, event and file
    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Trip snapshot ETag is stable, changes with a write and answers 304
    Given my checklist API role is "editor"
    When I fetch the trip snapshot
    And I fetch the trip snapshot again
    Then both trip snapshots share one ETag
    When I fetch the trip snapshot with the earlier ETag
    Then the trip snapshot answers 304 without a body
    When the trip is renamed through the snapshot API
    And I fetch the trip snapshot
    Then the trip snapshot ETag differs from the earlier one

  Scenario: Trip snapshot ETag stays stable when rows tie on position
    Given my checklist API role is "editor"
    And the trip has packing items and events sharing positions plus several reservations and expenses
    When I fetch the trip snapshot
    And I fetch the trip snapshot again
    Then both trip snapshots share one ETag
    When I fetch the trip snapshot with the earlier ETag
    Then the trip snapshot answers 304 without a body
    When the trip is renamed through the snapshot API
    And I fetch the trip snapshot with the earlier ETag
    Then the trip snapshot ETag differs from the earlier one

  Scenario Outline: Trip snapshot access by role
    Given my checklist API role is "<role>"
    When I fetch the trip snapshot
    Then the trip snapshot returns the trip with access role "<role>"

    Examples:
      | role   |
      | viewer |
      | editor |

  Scenario: Trip snapshot hides the trip from a non-member
    Given my checklist API role is "stranger"
    When I fetch the trip snapshot
    Then the trip snapshot answers 404 with code "not_found"

  Scenario: A reused trip UUID returns one trip with one cover
    Given a new trip id and name for the create trip API
    When I create the trip through the API with keys "first" and "second"
    Then both create trip API responses return the same trip
    And the create trip API stored one trip with three days
    And the created trip has one graphic cover
    When I list my trips through the API
    Then the created trip is listed once

  Scenario: A trip created with client day ids names its days and replays once
    Given a new trip id and name for the create trip API
    When I create the trip through the API with client day ids and keys "first" and "second"
    Then both create trip API responses return the same trip
    And the create trip API stored one trip with three days
    And the created trip's days carry the client day ids in order

  Scenario: Reusing a trip UUID with other client day ids conflicts
    Given a new trip id and name for the create trip API
    When I create the trip through the API with client day ids and then other client day ids
    Then the create trip API answers 409 with code "conflict"
    And the created trip's days carry the client day ids in order

  Scenario: A client day id already used by one of my trips conflicts and creates nothing
    Given a trip owned by someone else that is shared with me and one that is not
    When I create a trip through the API reusing a day id of my own trip
    Then the create trip API answers 409 with code "conflict"
    And the create trip API created no trip

  Scenario: A client day id held by a trip I cannot see is hidden and creates nothing
    Given a trip owned by someone else that is shared with me and one that is not
    When I create a trip through the API reusing a day id of the trip I cannot see
    Then the create trip API answers 404 with code "not_found"
    And the create trip API created no trip

  Scenario: A replayed Idempotency-Key returns one trip
    Given a new trip id and name for the create trip API
    When I create the trip through the API with keys "same" and "same"
    Then both create trip API responses return the same trip
    And the create trip API stored one trip with three days

  Scenario: Reusing a trip UUID for another name conflicts
    Given a new trip id and name for the create trip API
    When I create the trip through the API under another name
    Then the create trip API answers 409 with code "conflict"
    And the create trip API wrote nothing new

  Scenario: A trip create retried after the owner edited the trip returns the trip
    Given a new trip id and name for the create trip API
    When I create the trip through the API, edit its name elsewhere, and retry the create
    Then the retried create trip API answers 200 with the edited name
    And creating the trip again under another name answers 409 with code "conflict"

  Scenario: A trip UUID owned by someone else is hidden
    Given a new trip id and name for the create trip API
    And a trip owned by someone else that I cannot see
    When I create a trip through the API with that id
    Then the create trip API answers 404 with code "not_found"
    And the create trip API wrote nothing new

  Scenario Outline: A bad date range creates nothing
    Given a new trip id and name for the create trip API
    When <request>
    Then the create trip API answers 422 with code "validation_failed"
    And the create trip API created no trip

    Examples:
      | request                                           |
      | I create a trip through the API spanning 46 days  |
      | I create a trip through the API ending before it starts |
      | I create a trip through the API with 2 client day ids for 3 days |

  Scenario: Listing trips returns only owned and shared trips
    Given a trip owned by someone else that is shared with me and one that is not
    When I list my trips through the API
    Then my trip list holds my trip and the shared trip but not the other one

  Scenario: A manager deletes a trip and legacy documents with a retry
    Given I am signed in
    And a trip for the delete API where I am "manager"
    When I delete the trip through the API twice with the same key
    Then the trip delete API responses are both 204
    And the delete API trip and its legacy documents are removed

  Scenario Outline: A nonmanager cannot delete an existing trip
    Given I am signed in
    And a trip for the delete API where I am "<role>"
    When I delete the trip through the API twice with the same key
    Then the trip delete API responses are both <status>

    Examples:
      | role     | status |
      | editor   | 403    |
      | stranger | 404    |

  Scenario: Concurrent trip deletes both succeed
    Given I am signed in
    And a trip for the delete API where I am "manager"
    When I delete the trip concurrently through the API
    Then the trip delete API responses are both 204
    And the delete API trip and its legacy documents are removed
