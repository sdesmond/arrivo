@feat:api-days-events
Feature: Days, events and day notes API
  Background:
    Given a scenario-owned checklist API item

  Scenario: Editor partially edits a scheduled event and clears fields with null
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I patch the "scheduled" event through the event API with:
      """
      { "name": "Renamed dinner", "locationName": "New bistro" }
      """
    Then the event API returns 200
    And after reload the "scheduled" event is stored as:
      """
      {
        "name": "Renamed dinner",
        "locationName": "New bistro",
        "locationAddress": "1 API St",
        "note": "API note",
        "confirmationNumber": "API123",
        "startAt": "2026-08-02T19:00:00.000Z"
      }
      """
    When I patch the "scheduled" event through the event API with:
      """
      { "note": null, "confirmationNumber": null, "startAt": "" }
      """
    Then the event API returns 200
    And after reload the "scheduled" event is stored as:
      """
      { "name": "Renamed dinner", "locationName": "New bistro", "note": null, "confirmationNumber": null, "startAt": null }
      """
    When I patch the "scheduled" event through the event API with:
      """
      {}
      """
    Then the event API returns 200
    And the "scheduled" event is stored as:
      """
      { "name": "Renamed dinner", "note": null, "startAt": null }
      """

  Scenario: Editor edits a day-less event
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I patch the "day-less" event through the event API with:
      """
      { "name": "Renamed floating", "note": null }
      """
    Then the event API returns 200
    And after reload the "day-less" event is stored as:
      """
      { "name": "Renamed floating", "note": null, "dayId": null }
      """

  Scenario Outline: Denied event edits leave the event unchanged
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "<role>"
    When I patch the "scheduled" event through the event API with:
      """
      { "name": "Hacked" }
      """
    Then the event API returns <status> with code "<code>"
    And the "scheduled" event is stored as:
      """
      { "name": "API dinner", "note": "API note" }
      """
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid event edits never write
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I submit event API case "<case>"
    Then the event API returns 422 with code "validation_failed"
    And the "scheduled" event is stored as:
      """
      { "name": "API dinner", "note": "API note" }
      """
    Examples:
      | case         |
      | blank-name   |
      | null-name    |
      | bad-latitude |
      | unknown-key  |
      | position-key |
      | linked-id    |
      | malformed-id |

  Scenario: Keyed event edits replay once and conflict on a different body
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I send the keyed "scheduled" event edit "Keyed name" twice
    Then both keyed event edits return identical JSON naming "Keyed name"
    When I reuse the event edit key with the name "Other name"
    Then the event API returns 409 with code "conflict"
    And the "scheduled" event is stored as:
      """
      { "name": "Keyed name" }
      """

  Scenario: A second client saving an event it read before another edit is refused with 412
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When a client reads the "scheduled" event version
    And I patch the "scheduled" event with the version it read through the event API with:
      """
      { "name": "First client" }
      """
    Then the event API returns 200
    And the event API response carries the version after the one it read
    When I patch the "scheduled" event with the version it read through the event API with:
      """
      { "name": "Second client" }
      """
    Then the event API returns 412 with code "version_mismatch"
    And the "scheduled" event is stored as:
      """
      { "name": "First client" }
      """
    And the "scheduled" event version is 1 past the one it read
    When I patch the "scheduled" event with the version it read through the event API with:
      """
      {}
      """
    Then the event API returns 412 with code "version_mismatch"

  Scenario: A keyed retry of a save that landed replays instead of failing the version check
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When a client reads the "scheduled" event version
    And I patch the "scheduled" event with the version it read and a key through the event API with:
      """
      { "name": "Keyed save" }
      """
    Then the event API returns 200
    And the keyed retry returns the stored response of the first save
    And the "scheduled" event version is 1 past the one it read

  Scenario: Reordering the day between the read and the save does not make the save stale
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When a client reads the "scheduled" event version
    And the day of the events is reordered through the day order API
    And I patch the "scheduled" event with the version it read through the event API with:
      """
      { "name": "After reorder" }
      """
    Then the event API returns 200
    And the "scheduled" event is stored as:
      """
      { "name": "After reorder" }
      """

  Scenario: A web edit without If-Match still saves
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I patch the "scheduled" event through the event API with:
      """
      { "name": "No header" }
      """
    Then the event API returns 200
    And the "scheduled" event is stored as:
      """
      { "name": "No header" }
      """

  Scenario Outline: A malformed If-Match on an event edit is a 400 that writes nothing
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I patch the "scheduled" event with the If-Match case "<case>" through the event API with:
      """
      { "name": "Hacked" }
      """
    Then the event API returns 400 with code "bad_request"
    And the "scheduled" event is stored as:
      """
      { "name": "API dinner" }
      """
    Examples:
      | case        |
      | bare-number |
      | weak        |
      | star        |
      | zero        |
      | non-integer |
      | list        |

  Scenario: If-Match on a route that has not opted in is a 400 that writes nothing
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When I send a day reorder through the day order API with an If-Match header
    Then the event API returns 400 with code "bad_request"
    And the day order is not changed

  Scenario: A stale event delete is refused and a missing row still deletes
    Given scenario-owned scheduled and day-less events for the event API
    And my checklist API role is "editor"
    When a client reads the "scheduled" event version
    And I patch the "scheduled" event through the event API with:
      """
      { "name": "Edited meanwhile" }
      """
    And I delete the "scheduled" event with the version it read through the event API
    Then the event API returns 412 with code "version_mismatch"
    And the "scheduled" event still exists
    When I delete the "scheduled" event with the If-Match case "bare-number" through the event API
    Then the event API returns 400 with code "bad_request"
    And the "scheduled" event still exists
    When a client reads the "scheduled" event version
    And I delete the "scheduled" event with the version it read through the event API
    Then the event API returns 204
    And the "scheduled" event no longer exists
    When I delete the "scheduled" event with the version it read through the event API
    Then the event API returns 204

  Scenario: Editor reorders a mixed day through the API and a keyed retry replays without writing
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I PUT the reversed day order with an Idempotency-Key
    Then the day order API returns 200
    And after reload the day stores the reversed order
    And the day order API response lists the reversed order
    When another editor stores the original day order directly
    And I retry the same keyed day order PUT
    Then the day order API returns 200
    And the day stores the original order

  Scenario: A list already in stored order succeeds without changing the day
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I PUT the stored day order
    Then the day order API returns 200
    And the day stores the original order

  Scenario Outline: A stale or foreign day order list is a conflict that writes nothing
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I PUT the day order case "<case>"
    Then the day order API returns 409 with code "conflict"
    And the day stores the original order
    And the untouched day is unchanged
    Examples:
      | case         |
      | missing-item |
      | extra-item   |
      | foreign-item |
      | wrong-type   |

  Scenario: A repeated item in a day order list is rejected before any write
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I PUT the day order case "duplicate"
    Then the day order API returns 422 with code "validation_failed"
    And the day stores the original order

  Scenario Outline: Denied day order writes leave the day unchanged
    Given my checklist API role is "<role>"
    And the mixed day for the day order API
    When I PUT the reversed day order
    Then the day order API returns <status> with code "<code>"
    And the day stores the original order
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario: Editor inserts events after an event, at a position and at the end through the API
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the event "After first" after the first event through the day API
    Then the event create API returns 200
    And after reload the event "After first" sits at timeline index 1
    When I create the event "At front" at position 0 through the day API
    Then the event create API returns 200
    And after reload the event "At front" sits at timeline index 0
    When I create the event "At end" at the end through the day API
    Then the event create API returns 200
    And after reload the event "At end" sits at timeline index 6

  Scenario: A same-ID event create replays after another insert shifted it and rejects reuse
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the event "Retry me" with a client ID at position 1 through the day API
    And I create the event "Shifter" at position 1 through the day API
    And I retry the client ID event creation
    Then the retried event keeps its shifted position and the day holds it once
    When I reuse the client ID for the event "Different"
    Then the event create API returns 409 with code "conflict"
    And the day holds the client ID event once

  Scenario: Keyed event creates replay once and conflict on a different body
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I send the keyed event create "Keyed stop" twice
    Then both keyed event creates return identical JSON naming "Keyed stop"
    And the day holds 1 event named "Keyed stop"
    When I reuse the event create key with the name "Other stop"
    Then the event create API returns 409 with code "conflict"
    And the day holds 1 event named "Keyed stop"

  Scenario: An event create on a day that no longer exists is not found
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the event "Orphan" on a day that no longer exists
    Then the event create API returns 404 with code "not_found"

  Scenario Outline: Denied event creates leave the day unchanged
    Given my checklist API role is "<role>"
    And the mixed day for the day order API
    When I create the event "Denied" at the end through the day API
    Then the event create API returns <status> with code "<code>"
    And the day stores the original order
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid event creates never write
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I submit event create case "<case>"
    Then the event create API returns 422 with code "validation_failed"
    And the day stores the original order
    Examples:
      | case              |
      | blank-name        |
      | null-field        |
      | unknown-key       |
      | linked-day        |
      | linked-event-id   |
      | linked-after-id   |
      | negative-position |

  Scenario: Editor deletes events keeping and discarding documents and the discarded file is removed
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "editor"
    When I delete the "keep" event through the event delete API
    Then the event delete API returns 204
    And after reload the "keep" event is gone and its document is a trip document with its file kept
    When I delete the "discard" event through the event delete API
    Then the event delete API returns 204
    And after reload the "discard" event, its document and its expense are gone and its file is removed
    And no file deletion is left queued

  Scenario: A file left queued by a crash is removed by the next maintenance pass
    Given a stored file is left queued for deletion
    When I open the app
    Then the queued file and its queue row are removed

  Scenario: Editor deletes a day-less event
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "editor"
    When I delete the "day-less" event through the event delete API
    Then the event delete API returns 204
    And the "day-less" event is gone

  Scenario: Repeated and keyed event deletes succeed without further effect
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "editor"
    When I send the keyed "discard" event delete twice
    Then both keyed event deletes return 204
    And the "discard" event is gone
    When I delete the "discard" event through the event delete API
    Then the event delete API returns 204

  Scenario: A failed replay record write rolls an event delete back and keeps its file
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "editor"
    And the checklist API replay record write is set to fail
    When I send the keyed "discard" event delete twice
    Then the event delete API returns 500 with code "server_error"
    And the "discard" event, its document and its file are untouched
    When the checklist API replay record write is repaired
    And I send the keyed "discard" event delete twice
    Then both keyed event deletes return 204
    And the "discard" event is gone

  Scenario Outline: Denied event deletes leave the event and its documents unchanged
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "<role>"
    When I delete the "discard" event through the event delete API
    Then the event delete API returns <status> with code "<code>"
    And the "discard" event, its document and its file are untouched
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid event deletes never write
    Given scenario-owned events with documents for the event delete API
    And my checklist API role is "editor"
    When I submit event delete case "<case>"
    Then the event delete API returns 422 with code "validation_failed"
    And the "discard" event, its document and its file are untouched
    Examples:
      | case               |
      | missing-trip       |
      | linked-id          |
      | non-boolean-keep   |
      | unknown-key        |

  Scenario: Editor inserts notes at a position and at the end through the API among events and checklists
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the note "At front" at position 0 through the day API
    Then the note API returns 200
    And after reload the note "At front" sits at timeline index 0
    When I create the note "Between" at position 3 through the day API
    Then the note API returns 200
    And after reload the note "Between" sits at timeline index 3
    When I create the note "At end" at the end through the day API
    Then the note API returns 200
    And after reload the note "At end" sits at timeline index 6
    And the original items keep their relative order

  Scenario: A same-ID note create replays after another insert shifted it and rejects reuse
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the note "Retry me" with a client ID at position 1 through the day API
    And I create the note "Shifter" at position 1 through the day API
    And I retry the client ID note creation
    Then the retried note keeps its shifted position and the day holds it once
    When I reuse the client ID for the note "Different"
    Then the note API returns 409 with code "conflict"
    And the day holds the client ID note once

  Scenario: Keyed note creates replay once and conflict on a different body
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I send the keyed note create "Keyed note" twice
    Then both keyed note requests return identical JSON naming "Keyed note"
    And the day holds 1 note with the content "Keyed note"
    When I reuse the note create key with the content "Other note"
    Then the note API returns 409 with code "conflict"
    And the day holds 1 note with the content "Keyed note"

  Scenario: A note create on a day that no longer exists is not found
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I create the note "Orphan" on a day that no longer exists
    Then the note API returns 404 with code "not_found"

  Scenario Outline: Denied note creates leave the day unchanged
    Given my checklist API role is "<role>"
    And the mixed day for the day order API
    When I create the note "Denied" at the end through the day API
    Then the note API returns <status> with code "<code>"
    And the day stores the original order
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid note creates never write
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I submit note create case "<case>"
    Then the note API returns 422 with code "validation_failed"
    And the day stores the original order
    Examples:
      | case              |
      | missing-content   |
      | over-long-content |
      | non-text-content  |
      | unknown-key       |
      | linked-day        |
      | linked-note-id    |
      | negative-position |

  Scenario: Editor edits a note and repeating the same text writes nothing
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I patch the existing note with "Edited note"
    Then the note API returns 200
    And after reload the existing note holds "Edited note" in its original place
    When I patch the existing note with "Edited note"
    Then the note API returns 200
    And the existing note was not rewritten

  Scenario: Keyed note edits replay once and conflict on a different body
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I send the keyed note edit "Keyed edit" twice
    Then both keyed note requests return identical JSON naming "Keyed edit"
    And the existing note holds "Keyed edit"
    When I reuse the note edit key with the content "Other edit"
    Then the note API returns 409 with code "conflict"
    And the existing note holds "Keyed edit"

  Scenario: Editing a note that does not exist is not found
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I patch a note that does not exist
    Then the note API returns 404 with code "not_found"

  Scenario Outline: Denied note edits leave the note unchanged
    Given my checklist API role is "<role>"
    And the mixed day for the day order API
    When I patch the existing note with "Denied edit"
    Then the note API returns <status> with code "<code>"
    And the existing note was not rewritten
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid note edits never write
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I submit note edit case "<case>"
    Then the note API returns 422 with code "validation_failed"
    And the day stores the original order
    Examples:
      | case              |
      | missing-content   |
      | over-long-content |
      | unknown-key       |
      | linked-id         |

  Scenario: Editor deletes a note and the other items keep their order
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I delete the existing note through the note API
    Then the note API returns 204
    And after reload the existing note is gone and the other items keep their order
    When I delete the existing note through the note API
    Then the note API returns 204

  Scenario: Keyed note deletes succeed twice without further effect
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I send the keyed note delete twice
    Then both keyed note deletes return 204
    And the existing note is gone

  Scenario Outline: Denied note deletes leave the note in place
    Given my checklist API role is "<role>"
    And the mixed day for the day order API
    When I delete the existing note through the note API
    Then the note API returns <status> with code "<code>"
    And the day stores the original order
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid note deletes never write
    Given my checklist API role is "editor"
    And the mixed day for the day order API
    When I submit note delete case "<case>"
    Then the note API returns 422 with code "validation_failed"
    And the day stores the original order
    Examples:
      | case         |
      | missing-trip |
      | linked-id    |
      | unknown-key  |

  Scenario: Editor partially edits a day and clears text fields with null
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I patch the second day through the day API with:
      """
      { "label": "Old town", "subtitle": "Walking day", "weather": "Sunny", "travelSummary": "On foot" }
      """
    Then the day API returns 200
    And after reload the second day is stored as:
      """
      { "label": "Old town", "subtitle": "Walking day", "weather": "Sunny", "travelSummary": "On foot" }
      """
    When I patch the second day through the day API with:
      """
      { "subtitle": null }
      """
    Then the day API returns 200
    And after reload the second day is stored as:
      """
      { "label": "Old town", "subtitle": null, "weather": "Sunny", "travelSummary": "On foot" }
      """
    When I patch the second day through the day API with:
      """
      {}
      """
    Then the day API returns 200
    And the day API response is the second day as stored
    And after reload the second day is stored as:
      """
      { "label": "Old town", "subtitle": null, "weather": "Sunny", "travelSummary": "On foot" }
      """

  Scenario: Keyed day edits replay once and conflict on a different body
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I send the keyed day edit "Keyed day" twice
    Then the day API returns 200
    And after reload the second day is stored as:
      """
      { "label": "Keyed day" }
      """
    When I reuse the day edit key with the label "Other day"
    Then the day API returns 409 with code "conflict"
    And after reload the second day is stored as:
      """
      { "label": "Keyed day" }
      """

  Scenario: Editing a day that does not exist is not found
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I patch a day that does not exist through the day API
    Then the day API returns 404 with code "not_found"

  Scenario Outline: Denied day edits leave the days unchanged
    Given scenario-owned days for the day API
    And my checklist API role is "<role>"
    When I patch the second day through the day API with:
      """
      { "label": "Hacked" }
      """
    Then the day API returns <status> with code "<code>"
    And the stored days keep their original state
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid day edits never write
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I submit day edit case "<case>"
    Then the day API returns 422 with code "validation_failed"
    And the stored days keep their original state
    Examples:
      | case               |
      | null-label         |
      | over-long-label    |
      | over-long-subtitle |
      | non-text-weather   |
      | unknown-key        |
      | malformed-id       |

  Scenario: Editor appends a day, the trip end date follows and a same-ID retry replays
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I append a day with a client ID through the day API
    Then the appended day follows the last date and the trip ends on it
    When I retry the client ID day append
    Then the retry returns the stored day and the trip holds it once
    And the trip holds 4 days

  Scenario: A day append naming the next date lands on it and replays once under one key
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I send the keyed day append with the next date twice
    Then both keyed day requests return identical JSON for the client ID day
    And the appended day follows the last date and the trip ends on it
    And the trip holds 4 days

  Scenario: A day append naming a date that is not the next conflicts and writes nothing
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I append a day naming the trip's last existing date through the day API
    Then the day API returns 409 with code "conflict"
    And the stored days keep their original state
    When I append a day naming the date after the next through the day API
    Then the day API returns 409 with code "conflict"
    And the stored days keep their original state

  Scenario: A same-ID day append retry naming another date conflicts
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I append a day with a client ID and the next date through the day API
    And I retry the client ID day append naming another date
    Then the day API returns 409 with code "conflict"
    And the trip holds 4 days

  Scenario: Keyed day appends replay once and conflict on a different body
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I send the keyed day append twice
    Then both keyed day requests return identical JSON for the client ID day
    And the trip holds 4 days
    When I reuse the day append key without a client ID
    Then the day API returns 409 with code "conflict"
    And the trip holds 4 days

  Scenario: A day append at the 45-day cap is rejected and writes nothing
    Given scenario-owned days for the day API
    And the trip holds 45 days for the day API
    And my checklist API role is "editor"
    When I append a day through the day API
    Then the day API returns 422 with code "validation_failed"
    And the day API error message is "Max trip length is 45 days. Please shorten your date range."
    And the stored days keep their original state

  Scenario Outline: Denied day appends leave the trip unchanged
    Given scenario-owned days for the day API
    And my checklist API role is "<role>"
    When I append a day through the day API
    Then the day API returns <status> with code "<code>"
    And the stored days keep their original state
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid day appends never write
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I submit day append case "<case>"
    Then the day API returns 422 with code "validation_failed"
    And the stored days keep their original state
    Examples:
      | case         |
      | malformed-id |
      | unknown-key  |
      | bad-date     |

  Scenario: Editor removes an empty last day, the end date moves back and a repeat succeeds without effect
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I delete the last day through the day API
    Then the day API returns 204
    And the last day is gone and the trip ends on the second day's date
    When I delete the last day through the day API
    Then the day API returns 204
    And the trip holds 2 days

  Scenario: A populated last day needs confirmation and a confirmed removal deletes its content and files
    Given scenario-owned days for the day API
    And the last day holds an event with a document file for the day API
    And my checklist API role is "editor"
    When I delete the last day through the day API
    Then the day API returns 409 with code "confirmation_required"
    And the populated last day, its event and its file are untouched
    When I delete the last day through the day API confirming the destructive removal
    Then the day API returns 204
    And the populated last day, its event, document and file are gone

  Scenario: Guarded day removal refuses unseen content and accepts listed content
    Given scenario-owned days for the day API
    And the last day holds an event with a document file for the day API
    And my checklist API role is "editor"
    When I delete the last day listing "unseen" content
    Then the day API returns 409 with code "conflict"
    And the populated last day, its event and its file are untouched
    When I delete the last day listing "seen" content
    Then the day API returns 204
    And the populated last day, its event, document and file are gone

  Scenario: Keyed day deletes succeed twice without further effect
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I send the keyed day delete twice
    Then both keyed day deletes return 204
    And the last day is gone and the trip ends on the second day's date

  Scenario Outline: A day that is not the last cannot be removed
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I delete the <which> day through the day API
    Then the day API returns 409 with code "conflict"
    And the stored days keep their original state
    Examples:
      | which  |
      | first  |
      | second |

  Scenario: The only remaining day cannot be removed
    Given scenario-owned days for the day API
    And the trip holds only its first day for the day API
    And my checklist API role is "editor"
    When I delete the first day through the day API
    Then the day API returns 409 with code "conflict"
    And the stored days keep their original state

  Scenario Outline: Denied day deletes leave the trip unchanged
    Given scenario-owned days for the day API
    And the last day holds an event with a document file for the day API
    And my checklist API role is "<role>"
    When I delete the last day through the day API confirming the destructive removal
    Then the day API returns <status> with code "<code>"
    And the populated last day, its event and its file are untouched
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Invalid day deletes never write
    Given scenario-owned days for the day API
    And my checklist API role is "editor"
    When I submit day delete case "<case>"
    Then the day API returns 422 with code "validation_failed"
    And the stored days keep their original state
    Examples:
      | case             |
      | missing-trip     |
      | malformed-id     |
      | unknown-key      |
      | bad-confirmation |
