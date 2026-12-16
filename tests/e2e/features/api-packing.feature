@feat:api-packing
Feature: Packing lists and templates API
  Background:
    Given a scenario-owned checklist API item

  Scenario: Packing item writes use absolute state and idempotent deletion
    Given a scenario-owned packing API item
    When I repeat packing item edits and deletes through the API
    Then the deleted packing item is absent

  Scenario Outline: Packing item writes deny access after a cached response
    Given a scenario-owned packing API item
    When I commit a keyed packing item edit
    And my checklist API role is "<role>"
    And I retry the keyed packing item edit and attempt a delete
    Then the packing API denies both writes with <status> and preserves the item

    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Keyed packing deletion replays and rejects reuse on another item
    Given a scenario-owned packing API item
    When I delete a packing item twice with a key and reuse it on another item
    Then the keyed packing deletion replays and the other item remains

  Scenario Outline: Cached packing deletion rechecks trip access
    Given a scenario-owned packing API item
    When I commit a keyed packing item deletion
    And my checklist API role is "<role>"
    And I retry the keyed packing item deletion
    Then the keyed packing deletion is denied with <status>

    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Reordering a packing list stores the submitted order
    Given scenario-owned packing items for the packing order API
    And my checklist API role is "editor"
    When I PUT the reversed packing order
    Then the packing order API returns 200
    And the packing order is stored reversed

  Scenario Outline: A stale, partial or foreign packing list conflicts and writes nothing
    Given scenario-owned packing items for the packing order API
    And my checklist API role is "editor"
    When I PUT the packing order case "<case>"
    Then the packing order API returns 409 with code "conflict"
    And the packing order stays as seeded
    Examples:
      | case    |
      | partial |
      | extra   |
      | foreign |

  Scenario Outline: Packing order requires editor access
    Given scenario-owned packing items for the packing order API
    And my checklist API role is "<role>"
    When I PUT the reversed packing order
    Then the packing order API returns <status> with code "<code>"
    And the packing order stays as seeded
    Examples:
      | role     | status | code      |
      | viewer   | 403    | forbidden |
      | stranger | 404    | not_found |

  Scenario: A named packing list order cannot take in a default-list item
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I PUT the named packing list order including the default-list item
    Then the scoped packing order API returns 409
    And the named packing list keeps its seeded order
    And the default-list packing item is untouched

  Scenario: Reordering a named packing list leaves the default list alone
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I PUT the reversed named packing list order
    Then the scoped packing order API returns 200
    And the named packing list is stored reversed
    And the default-list packing item is untouched

  Scenario: Packing creation retries a client ID without shifting the list twice
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I create and retry an inline packing item
    Then the packing creation replay preserves the scoped order
    And the default-list packing item is untouched

  Scenario Outline: Packing creation requires editor access
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "<role>"
    When I attempt a packing creation
    Then the scoped packing order API returns <status>
    And the named packing list keeps its seeded order
    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Packing creation rejects a section from another list
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I create a packing item with a foreign list section
    Then the scoped packing order API returns 422
    And the named packing list keeps its seeded order
    And the default-list packing item is untouched

  Scenario Outline: Keyed packing creation and section removal recheck access on replay
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I commit a keyed packing "<operation>" request
    And my checklist API role is "<role>"
    And I replay the keyed packing request
    Then the scoped packing order API returns <status>
    Examples:
      | operation | role     | status |
      | create    | viewer   | 403    |
      | create    | stranger | 404    |
      | section   | viewer   | 403    |
      | section   | stranger | 404    |

  Scenario: Authorized deletion of a missing packing section succeeds
    Given scenario-owned default-list and named-list packing items for the packing order API
    And my checklist API role is "editor"
    When I delete a missing packing section
    Then the scoped packing order API returns 204
    And the named packing list keeps its seeded order
    And the default-list packing item is untouched

  Scenario: Creating a packing list replays its client ID and appends it last
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I create a packing list through the API twice with the same id
    Then both packing list creations return 200 for one list at position 2
    And creating the same id with another name returns 409 and the name is unchanged

  Scenario: A packing list create retried after a rename returns the renamed list
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I create a packing list through the API, rename it elsewhere, and retry the create
    Then the retried packing list creation returns 200 with the renamed list
    And creating that id under a third name returns 409 and the renamed list stays

  Scenario: Adding an item to a full packing list is refused
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    And the kept packing list already holds 1000 items
    When I add an item to the kept packing list through the API
    Then the packing list API returns 422 with code "validation_failed"

  Scenario Outline: A packing list name over the limit is rejected without changes
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I <operation> a packing list named with 31 characters
    Then the packing list API returns 422 with code "validation_failed"
    And the packing lists are unchanged

    Examples:
      | operation |
      | create    |
      | rename    |

  Scenario: Renaming a packing list returns it and a missing or foreign list is 404
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I rename the packing list through the API
    Then the packing list API returns the renamed list
    And renaming a missing packing list returns 404

  Scenario: Deleting a packing list removes its items and leaves the others
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I delete the packing list through the API twice and a missing list once
    Then the packing list deletions return 204
    And only the other list and the default items remain

  Scenario Outline: Packing list writes require editor access
    Given a scenario-owned packing list API fixture
    And my checklist API role is "<role>"
    When I attempt every packing list write through the API
    Then every packing list write returns <status> with code "<code>"
    And the packing lists are unchanged

    Examples:
      | role     | status | code      |
      | viewer   | 403    | forbidden |
      | stranger | 404    | not_found |

  Scenario: Saving a packing list as a template copies only that list and replays safely
    Given a scenario-owned packing list API fixture
    And the doomed packing list also holds a section with an item
    And my checklist API role is "editor"
    When I save the doomed packing list as a template twice with one key and once with another
    Then the template saves answer 200 and hold only the doomed list items once

  Scenario: Saving a packing list under a used template id with another name conflicts
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I save the doomed packing list as a template under another name
    Then the second template save conflicts and the template keeps its name

  Scenario: Saving a packing list under another user's template id is not found
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I save the doomed packing list under the id of another user's template
    Then the template save answers 404 with code "not_found" and nothing was copied

  Scenario: Saving an empty, missing or wrong-trip packing list writes nothing
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I save an empty packing list, a missing list and a list of another trip as templates
    Then the template saves answer 422 then 404 then 404 and write nothing

  Scenario Outline: Saving a packing list as a template requires editor access
    Given a scenario-owned packing list API fixture
    And my checklist API role is "<role>"
    When I attempt to save the doomed packing list as a template
    Then the template save is denied with <status> and nothing is written

    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Saving a packing list as a template replay rechecks access
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I commit a keyed save of the doomed packing list as a template
    And my checklist API role is "viewer"
    And I replay the keyed template save
    Then the keyed template save replay is forbidden

  Scenario: Template pull ignores foreign templates and replays safely
    Given a scenario-owned packing list API fixture
    And owned and foreign templates for the packing pull API
    And my checklist API role is "editor"
    When I pull those templates twice with the same key and once with a fresh key
    Then the packing pull API replays counts and ignores the foreign template

  Scenario: Pulling templates past the list cap is refused
    Given a scenario-owned packing list API fixture
    And owned and foreign templates for the packing pull API
    And my checklist API role is "editor"
    And the kept packing list already holds 1000 items
    When I attempt the packing template pull API
    Then the packing pull API refuses the pull as over the list cap and adds nothing

  Scenario Outline: Template pull requires editor access
    Given a scenario-owned packing list API fixture
    And owned and foreign templates for the packing pull API
    And my checklist API role is "<role>"
    When I attempt the packing template pull API
    Then the packing pull API denies access with <status>

    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Template pull replay rechecks access
    Given a scenario-owned packing list API fixture
    And owned and foreign templates for the packing pull API
    And my checklist API role is "editor"
    When I commit a keyed template pull
    And my checklist API role is "viewer"
    And I replay the keyed template pull
    Then the packing pull replay is forbidden

  Scenario: Template pull scopes names and sections to the selected list
    Given a scenario-owned packing list API fixture
    And a sectioned template and matching item in another list for the packing pull API
    And my checklist API role is "editor"
    When I pull that sectioned template into the selected list
    Then the packing pull stores the item under its section in that list

  Scenario: Creating a packing template with a retried key stores one row
    Given I am signed in
    And a new template id and name for the packing template API
    When I create that template through the API twice with the same key
    Then the packing template API answered 200 each time with one stored row

  Scenario: Reusing a template id under another name conflicts
    Given I am signed in
    And a new template id and name for the packing template API
    When I create that template through the API under another name
    Then the packing template API answered 409 with code "conflict"
    And the stored template keeps its first name

  Scenario: A different user's template id is not found
    Given I am signed in
    And a new template id and name for the packing template API
    And my own and a different user's templates for the packing template API
    When I create a template through the API with the id of a different user's template
    Then the packing template API answered 404 with code "not_found"
    And the different user's template is unchanged

  Scenario: Listing templates shows only my own
    Given I am signed in
    And a new template id and name for the packing template API
    And my own and a different user's templates for the packing template API
    When I list my templates through the API
    Then my template list holds my template but not the different user's

  Scenario: Foreign template lifecycle is hidden
    Given I am signed in
    And a new template id and name for the packing template API
    And my own and a different user's templates for the packing template API
    When I request and mutate the foreign template through the API
    Then foreign template lifecycle responses hide ownership
    And the different user's template is unchanged

  Scenario: Deleted templates stay deleted on keyed replay
    Given I am signed in
    And a new template id and name for the packing template API
    When I create, rename and delete that template and replay both writes
    Then the deleted template remains absent on replay

  Scenario: Deleting a template cascades its items
    Given I am signed in
    And an owned template with an item for the packing template API
    When I delete the owned template through the API twice
    Then the template and its items are gone

  Scenario: Saved template replay after deletion stays deleted
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I commit a keyed save of the doomed packing list as a template
    And I delete that saved template through the API
    And I replay the keyed template save
    Then the deleted saved template replay is not found

  Scenario: A create sent after its template was deleted conflicts instead of bringing it back
    Given I am signed in
    And a new template id and name for the packing template API
    When I create, delete and recreate that template under the same id without a key
    Then the recreated template conflicts and stays absent

  Scenario: A selected-list save sent after its template was deleted conflicts instead of bringing it back
    Given a scenario-owned packing list API fixture
    And my checklist API role is "editor"
    When I commit a keyed save of the doomed packing list as a template
    And I delete that saved template through the API
    And I save the doomed packing list as a template again under a fresh key
    Then the save after deletion conflicts and the template stays absent

  Scenario: Owned template detail returns items in order
    Given an owned template with ordered items for the packing template API
    When I request that template detail through the API
    Then the owned template detail contains its items in order

  Scenario: Invalid template lifecycle requests do not write
    Given an owned template with ordered items for the packing template API
    When I send invalid template lifecycle requests
    Then those lifecycle requests are rejected and the template is unchanged

  Scenario: Template items insert at the end, before and after an anchor and replay safely
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I add template items at the end, before and after the first item through the API
    Then the template items read back in the order sent without a duplicate

  Scenario: Template item edits persist and a deleted item is not recreated by a replay
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I edit, delete and then replay the creation of a template item through the API
    Then the template item was edited and removed and is not recreated

  Scenario: Removing a template section deletes its items
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I remove the template section through the API with mode "delete-items"
    Then the template section is gone and its items are deleted

  Scenario: Removing a template section can ungroup its items
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I remove the template section through the API with mode "move-items-to-ungrouped"
    Then the template section is gone and its items are ungrouped

  Scenario: Deleting a template section as a plain item leaves its items ungrouped
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I delete the template section through the item API
    Then the template section is gone and its items are ungrouped

  Scenario: Template item requests cannot reach another user's template
    Given I am signed in
    And owned and foreign sectioned templates for the template item API
    When I send template item requests that reference the other user's template
    Then those template item requests are refused and neither template changed

  Scenario: Template ordering persists and rejects stale and foreign items
    Given a new template id and name for the packing template API
    And owned and foreign sectioned templates for the template item API
    When I reorder template items and submit stale and foreign orders through the API
    Then the reordered template persists and rejected orders leave it unchanged
