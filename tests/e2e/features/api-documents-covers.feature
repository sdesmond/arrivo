@feat:api-documents-covers
Feature: Documents and covers API
  Background:
    Given a scenario-owned checklist API item

  Scenario: Editor uploads a trip document through the API and it persists
    Given my checklist API role is "editor"
    When I upload "boarding.pdf" as a PDF through the document API
    Then the document API returns 200
    And the uploaded document is a PDF trip document named "boarding.pdf"
    And the trip holds 1 uploaded file
    And after reload the Documents tab lists "boarding.pdf"

  Scenario: A stored file can be verified, revalidated and resumed
    Given my checklist API role is "editor"
    When I upload "resume.pdf" as a PDF through the document API
    Then the document API returns 200
    And the stored file downloads whole with an ETag and byte-range support
    And a HEAD of the stored file returns the same validators and no body
    And a range request for the first 4 bytes of the stored file returns 206 with those bytes
    And a conditional request with the stored file's ETag returns 304

  Scenario: A same-id retry of the same file returns the stored document and keeps one file
    Given my checklist API role is "editor"
    When I upload "retry.pdf" as a PDF with the scenario document id through the document API
    And I upload "retry.pdf" as a PDF with the scenario document id through the document API
    Then both document API uploads return the same stored document
    And the trip stores 1 trip document
    And the trip holds 1 uploaded file

  Scenario: A retry sent after the document was deleted conflicts instead of bringing it back
    Given my checklist API role is "editor"
    When I upload "retry.pdf" as a PDF with the scenario document id through the document API
    And I delete the document with the scenario document id through the document API
    Then the document API returns 204
    When I upload "retry.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 409 with code "conflict"
    And the trip stores 0 trip documents
    And the trip holds 0 uploaded files
    When I upload "retry.pdf" as a PDF through the document API
    Then the document API returns 200
    And the trip stores 1 trip document
    And the trip holds 1 uploaded file

  Scenario Outline: A <resource> create retried after the delete conflicts instead of bringing it back
    Given my checklist API role is "editor"
    When I create a "<resource>" with a client id through the API
    And I delete that resource through the API
    And I retry the create with the same client id
    Then the client-id create returns 409 with code "conflict" and stores nothing
    When I send the create again with a new client id
    Then the client-id create returns 200 and stores it once

    Examples:
      | resource        |
      | event           |
      | day note        |
      | trip note       |
      | checklist       |
      | packing item    |
      | packing section |
      | packing list    |
      | trip            |
      | checklist item  |
      | day             |

  Scenario: Reusing a document id for a different file conflicts and stores nothing more
    Given my checklist API role is "editor"
    When I upload "first.pdf" as a PDF with the scenario document id through the document API
    And I upload "second.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 409 with code "conflict"
    And the trip stores 1 trip document
    And the trip holds 1 uploaded file

  Scenario: A document id held by a trip the user cannot see is never returned
    Given my checklist API role is "editor"
    And a document with the scenario document id exists in a trip I cannot see
    When I upload "probe.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 404 with code "not_found"
    And the response does not reveal the hidden document
    And the trip holds 0 uploaded files

  Scenario Outline: Denied document uploads store nothing
    Given my checklist API role is "<role>"
    When I upload "denied.pdf" as a PDF through the document API
    Then the document API returns <status> with code "<code>"
    And the trip stores 0 trip documents
    And the trip holds 0 uploaded files
    Examples:
      | role      | status | code            |
      | viewer    | 403    | forbidden       |
      | stranger  | 404    | not_found       |
      | anonymous | 401    | unauthenticated |

  Scenario Outline: Bad document uploads never store anything
    Given my checklist API role is "editor"
    When I submit document upload case "<case>"
    Then the document API returns <status> with code "<code>"
    And the trip stores 0 trip documents
    And the trip holds 0 uploaded files
    Examples:
      | case             | status | code               |
      | oversize-file    | 413    | payload_too_large  |
      | oversize-body    | 413    | payload_too_large  |
      | disallowed-type  | 422    | validation_failed  |
      | mismatched-type  | 422    | validation_failed  |
      | missing-file     | 422    | validation_failed  |
      | bad-id           | 422    | validation_failed  |
      | unknown-field    | 422    | validation_failed  |
      | keyed            | 400    | bad_request        |
      | no-client-header | 403    | forbidden          |
      | cross-origin     | 403    | forbidden          |

  Scenario Outline: Scoped uploads persist once across a client-id replay
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I upload "scoped.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 200
    And the returned document belongs to its intended scope
    When I upload "scoped.pdf" as a PDF with the scenario document id through the document API
    Then both document API uploads return the same stored document
    And the scoped document API stores 1 document and 1 file
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Scoped upload authorization runs before storage
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "<role>"
    When I upload "denied.pdf" as a PDF through the document API
    Then the document API returns <status> with code "<code>"
    And the scoped document API stores 0 documents and 0 files
    Examples:
      | scope       | role      | status | code            |
      | event       | viewer    | 403    | forbidden       |
      | event       | stranger  | 404    | not_found       |
      | reservation | viewer    | 403    | forbidden       |
      | reservation | stranger  | 404    | not_found       |
      | event       | anonymous | 401    | unauthenticated |
      | reservation | anonymous | 401    | unauthenticated |

  Scenario Outline: Scoped upload policy and cross-site failures leave no files or rows
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I submit document upload case "<case>"
    Then the document API returns <status> with code "<code>"
    And the scoped document API stores 0 documents and 0 files
    Examples:
      | scope       | case             | status | code              |
      | event       | oversize-file    | 413    | payload_too_large |
      | event       | oversize-body    | 413    | payload_too_large |
      | event       | unknown-field    | 422    | validation_failed |
      | event       | keyed            | 400    | bad_request       |
      | event       | disallowed-type  | 422    | validation_failed |
      | event       | mismatched-type  | 422    | validation_failed |
      | event       | missing-file     | 422    | validation_failed |
      | event       | bad-id           | 422    | validation_failed |
      | event       | invalid-target   | 422    | validation_failed |
      | event       | missing-target   | 404    | not_found         |
      | event       | no-client-header | 403    | forbidden         |
      | event       | cross-origin     | 403    | forbidden         |
      | reservation | oversize-file    | 413    | payload_too_large |
      | reservation | oversize-body    | 413    | payload_too_large |
      | reservation | unknown-field    | 422    | validation_failed |
      | reservation | keyed            | 400    | bad_request       |
      | reservation | disallowed-type  | 422    | validation_failed |
      | reservation | mismatched-type  | 422    | validation_failed |
      | reservation | missing-file     | 422    | validation_failed |
      | reservation | bad-id           | 422    | validation_failed |
      | reservation | invalid-target   | 422    | validation_failed |
      | reservation | missing-target   | 404    | not_found         |
      | reservation | no-client-header | 403    | forbidden         |
      | reservation | cross-origin     | 403    | forbidden         |

  Scenario Outline: Scoped upload conflicts discard the second file
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I upload "scoped.pdf" as a PDF with the scenario document id through the document API
    And I upload "changed.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 409 with code "conflict"
    And the scoped document API stores 1 document and 1 file
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Scoped uploads conceal inaccessible document IDs
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    And a document with the scenario document id exists in a trip I cannot see
    When I upload "probe.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 404 with code "not_found"
    And the response does not reveal the hidden document
    And the scoped document API stores 0 documents and 0 files
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Concurrent scoped same-id uploads retain one attachment and file
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I concurrently retry the scoped document upload
    Then every concurrent document upload returns the same stored document
    And the scoped document API stores 1 document and 1 file
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Scoped same-id collisions preserve the original target and remove losing files
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I upload "scoped.pdf" as a PDF with the scenario document id through the document API
    Then the document API returns 200
    When I reuse the document id on a different "<change>"
    Then the document API returns 409 with code "conflict"
    And the scoped document API stores 1 document and 1 file
    Examples:
      | scope       | change |
      | event       | target |
      | event       | scope  |
      | reservation | target |
      | reservation | scope  |

  Scenario Outline: Rename and delete document mutations persist with replay and repeat deletion
    Given a scenario-owned "<scope>" document ready for mutation
    When I submit document mutation "PATCH" case "keyed"
    Then the document API returns 200
    When the document name is changed behind the API to "Behind.pdf"
    And I submit document mutation "PATCH" case "keyed"
    Then the last two document mutation responses match
    And the document mutation persisted name "Behind.pdf"
    When I submit document mutation "DELETE" case "keyed"
    Then the document API returns 204
    When I submit document mutation "DELETE" case "keyed"
    Then the last two document mutation responses match
    When I submit document mutation "DELETE" case "normal"
    Then the document API returns 204
    And the document mutation removed its row and file
    Examples:
      | scope       |
      | trip        |
      | event       |
      | reservation |

  Scenario Outline: Document mutations validate names and refuse out of scope fields
    Given a scenario-owned "<scope>" document ready for mutation
    When I submit document mutation "PATCH" case "<case>"
    Then the document API returns 422 with code "validation_failed"
    And the document mutation persisted name "original.pdf"
    Examples:
      | scope       | case          |
      | trip        | blank         |
      | event       | long          |
      | reservation | blank         |
      | reservation | long          |
      | trip        | unknown-field |

  Scenario Outline: Document mutations enforce access and same site protections
    Given a scenario-owned "reservation" document ready for mutation
    And my checklist API role is "<role>"
    When I submit document mutation "<method>" case "<case>"
    Then the document API returns <status> with code "<code>"
    And the document mutation persisted name "original.pdf"
    Examples:
      | method | role      | case             | status | code            |
      | PATCH  | viewer    | normal           | 403    | forbidden       |
      | DELETE | viewer    | normal           | 403    | forbidden       |
      | PATCH  | stranger  | normal           | 404    | not_found       |
      | DELETE | stranger  | normal           | 404    | not_found       |
      | PATCH  | anonymous | normal           | 401    | unauthenticated |
      | DELETE | anonymous | normal           | 401    | unauthenticated |
      | PATCH  | editor    | no-client-header | 403    | forbidden       |
      | DELETE | editor    | no-client-header | 403    | forbidden       |
      | PATCH  | editor    | cross-origin     | 403    | forbidden       |
      | DELETE | editor    | cross-origin     | 403    | forbidden       |
      | PATCH  | editor    | unknown          | 404    | not_found       |
      | DELETE | editor    | foreign-trip     | 404    | not_found       |

  Scenario: An empty document patch leaves its stored name intact
    Given a scenario-owned "trip" document ready for mutation
    When I submit document mutation "PATCH" case "empty"
    Then the document API returns 200
    And the document mutation persisted name "original.pdf"

  Scenario: A rolled-back document delete keeps its row and file without queue residue
    Given a scenario-owned "reservation" document ready for mutation
    When I force the scenario document delete transaction to roll back
    Then the document API returns 500 with code "server_error"
    And the document mutation persisted name "original.pdf"
    And the rolled-back document has no queued file deletion

  Scenario Outline: Document scope attach retries and promotion persist
    Given a scenario-owned "trip" document ready for mutation
    When I set the document scope to "<scope>" case "normal"
    Then the document API returns 200
    And the document has persisted "<scope>" scope
    When I set the document scope to "<scope>" case "normal"
    Then the last two document mutation responses match
    And the document has persisted "<scope>" scope
    When I set the document scope to "<scope>" case "promote"
    Then the document API returns 200
    And the document has persisted "trip" scope
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario: Moving a reservation document to an event clears reservation scope
    Given a scenario-owned "reservation" document ready for mutation
    When I set the document scope to "event" case "normal"
    Then the document API returns 200
    And the document has persisted "event" scope

  Scenario Outline: Keyed document scope replay preserves later promotion
    Given a scenario-owned "trip" document ready for mutation
    When I set the document scope to "<scope>" case "keyed"
    Then the document API returns 200
    And the document has persisted "<scope>" scope
    When I set the document scope to "<scope>" case "promote"
    Then the document API returns 200
    And the document has persisted "trip" scope
    When I set the document scope to "<scope>" case "keyed"
    Then the document API returns 200
    And the document has persisted "trip" scope
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Document scope validation and trip isolation preserve original scope
    Given a scenario-owned "trip" document ready for mutation
    When I set the document scope to "<scope>" case "<case>"
    Then the document API returns <status> with code "<code>"
    And the document has persisted "trip" scope
    Examples:
      | scope       | case      | status | code              |
      | event       | missing   | 404    | not_found         |
      | reservation | missing   | 404    | not_found         |
      | event       | foreign   | 404    | not_found         |
      | reservation | foreign   | 404    | not_found         |
      | event       | both      | 422    | validation_failed |
      | reservation | both-null | 422    | validation_failed |
      | event       | linked    | 422    | validation_failed |
      | reservation | linked    | 422    | validation_failed |
      | event       | malformed | 422    | validation_failed |
      | reservation | malformed | 422    | validation_failed |

  Scenario Outline: Document scope changes require editor and same-site client
    Given a scenario-owned "trip" document ready for mutation
    And my checklist API role is "<role>"
    When I set the document scope to "<scope>" case "<case>"
    Then the document API returns <status> with code "<code>"
    And the document has persisted "trip" scope
    Examples:
      | scope       | role      | case             | status | code            |
      | event       | viewer    | normal           | 403    | forbidden       |
      | reservation | viewer    | normal           | 403    | forbidden       |
      | event       | stranger  | normal           | 404    | not_found       |
      | reservation | stranger  | normal           | 404    | not_found       |
      | event       | anonymous | normal           | 401    | unauthenticated |
      | reservation | anonymous | normal           | 401    | unauthenticated |
      | event       | editor    | cross-origin     | 403    | forbidden       |
      | reservation | editor    | cross-origin     | 403    | forbidden       |
      | event       | editor    | no-client-header | 403    | forbidden       |
      | reservation | editor    | no-client-header | 403    | forbidden       |

  Scenario Outline: Mixed-trip document ancestry is concealed from rename, empty patch and delete
    Given a scenario-owned "trip" document ready for mutation
    And the scenario document claims "<claim>" of another trip I also edit
    When I submit document mutation "<method>" case "<case>"
    Then the document API returns 404 with code "not_found"
    And the corrupted document row and file are unchanged
    Examples:
      | claim        | method | case             |
      | reservation  | PATCH  | normal           |
      | reservation  | PATCH  | empty            |
      | reservation  | DELETE | normal           |
      | reservation  | DELETE | owned-other-trip |
      | event        | PATCH  | normal           |
      | event        | DELETE | owned-other-trip |
      | legacy mixed | PATCH  | normal           |
      | legacy mixed | PATCH  | empty            |
      | legacy mixed | DELETE | normal           |
      | legacy mixed | DELETE | owned-other-trip |

  Scenario Outline: Mixed-trip document ancestry blocks attaching and promoting
    Given a scenario-owned "trip" document ready for mutation
    And the scenario document claims "<claim>" of another trip I also edit
    When I set the document scope to "<scope>" case "<case>"
    Then the document API returns 404 with code "not_found"
    And the corrupted document row and file are unchanged
    Examples:
      | claim        | scope       | case    |
      | reservation  | event       | normal  |
      | event        | reservation | normal  |
      | legacy mixed | reservation | normal  |
      | legacy mixed | event       | normal  |
      | legacy mixed | event       | promote |
      | event        | reservation | promote |

  Scenario: A keyed document rename is not replayed once the document ancestry is inconsistent
    Given a scenario-owned "trip" document ready for mutation
    When I submit document mutation "PATCH" case "keyed"
    Then the document API returns 200
    Given the scenario document claims "reservation" of another trip I also edit
    When I submit document mutation "PATCH" case "keyed"
    Then the document API returns 404 with code "not_found"
    And the last document API response does not contain "Renamed.pdf"
    And the corrupted document row and file are unchanged

  Scenario: A keyed document scope change is not replayed once the document ancestry is inconsistent
    Given a scenario-owned "trip" document ready for mutation
    When I set the document scope to "event" case "keyed"
    Then the document API returns 200
    Given the scenario document claims "reservation" of another trip I also edit
    When I set the document scope to "event" case "keyed"
    Then the document API returns 404 with code "not_found"
    And the last document API response does not contain "original.pdf"
    And the corrupted document row and file are unchanged

  Scenario: A trip document exactly at the 25 MiB limit is stored once
    Given my checklist API role is "editor"
    When I submit document upload case "exact-limit"
    Then the document API returns 200
    And the exact-limit document is stored once in its scope
    And the trip holds 1 uploaded file

  Scenario Outline: A scoped document exactly at the 25 MiB limit is stored once
    Given a scenario-owned "<scope>" document API target
    And my checklist API role is "editor"
    When I submit document upload case "exact-limit"
    Then the document API returns 200
    And the exact-limit document is stored once in its scope
    Examples:
      | scope       |
      | event       |
      | reservation |

  Scenario Outline: Cached document replay denies access lost after a successful write
    Given a scenario-owned "trip" document ready for mutation
    And my checklist API role is "editor"
    When I commit the keyed document operation "<operation>"
    And my checklist API role is "<role>"
    And I replay the exact committed document request
    Then the document replay returns <status> with code "<code>" and preserves the committed snapshot
    Examples:
      | operation | role     | status | code      |
      | rename    | viewer   | 403    | forbidden |
      | rename    | stranger | 404    | not_found |
      | scope     | viewer   | 403    | forbidden |
      | scope     | stranger | 404    | not_found |
      | delete    | viewer   | 403    | forbidden |
      | delete    | stranger | 404    | not_found |

  Scenario: A changed document rename with the same key conflicts and keeps the first name
    Given a scenario-owned "trip" document ready for mutation
    When I submit document mutation "PATCH" case "keyed"
    Then the document API returns 200
    When I submit document mutation "PATCH" case "keyed-changed"
    Then the document API returns 409 with code "conflict"
    And the document mutation persisted name "Renamed.pdf"

  Scenario: A changed document scope with the same key conflicts and keeps the first scope
    Given a scenario-owned "trip" document ready for mutation
    When I set the document scope to "event" case "keyed"
    Then the document API returns 200
    And the document has persisted "event" scope
    When I set the document scope to "reservation" case "keyed-changed"
    Then the document API returns 409 with code "conflict"
    And the document has persisted "event" scope

  Scenario: Editor selects and removes a cover through the API
    Given a scenario-owned trip for the cover API
    When I select an attributed cover through the API
    Then the attributed API cover persists
    When I remove the cover through the API
    Then the API cover is a graphic without attribution

  Scenario Outline: Cover API rejects unsafe input atomically
    Given a scenario-owned trip for the cover API
    When I submit cover API case "<case>"
    Then the cover API returns <status> without changing the cover
    Examples:
      | case                | status |
      | unsafe-image        | 422    |
      | unsafe-photographer | 422    |
      | foreign-storage     | 422    |
      | unknown-field       | 422    |
      | delete-field        | 422    |
      | cross-site          | 403    |

  Scenario Outline: Cover API enforces collaborator access
    Given a scenario-owned trip for the cover API
    And my cover API role is "<role>"
    When I submit cover API case "valid"
    Then the cover API returns <status> without changing the cover
    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Keyed cover replays retain their original result after later changes
    Given a scenario-owned trip for the cover API
    When I replay keyed cover writes after later changes
    Then the attributed API cover persists

  Scenario: Stored map cover is deleted only after committed removal
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    When I remove the cover through the API
    Then the API cover is a graphic without attribution
    And the replaced stored cover file is removed after commit

  Scenario: Cover rollback retains original row and stored map file
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    When I force the cover cleanup transaction to roll back
    Then the rolled-back cover file and row remain

  Scenario: Editor uploads a GIF then a PNG cover through the API and attribution is cleared
    Given a scenario-owned trip for the cover API
    When I select an attributed cover through the API
    And I upload a "GIF" cover through the API
    Then the API cover is a stored upload without attribution
    When I upload a "PNG" cover through the API
    Then the API cover is a stored upload without attribution

  Scenario: Cover upload replaces a stored cover and removes the old file after commit
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    When I upload a "PNG" cover through the API
    Then the API cover is a stored upload without attribution
    And the replaced stored cover file is removed after commit

  Scenario Outline: Cover upload API rejects unsafe input atomically
    Given a scenario-owned trip for the cover API
    When I submit cover upload API case "<case>"
    Then the cover API returns <status> without changing the cover
    And the cover upload API returns <status> with code "<code>"
    And the cover upload stored no new file
    Examples:
      | case             | status | code              |
      | oversize-file    | 413    | payload_too_large |
      | oversize-body    | 413    | payload_too_large |
      | disallowed-type  | 422    | validation_failed |
      | mismatched-type  | 422    | validation_failed |
      | missing-file     | 422    | validation_failed |
      | unknown-field    | 422    | validation_failed |
      | keyed            | 400    | bad_request       |
      | no-client-header | 403    | forbidden         |
      | cross-origin     | 403    | forbidden         |

  Scenario Outline: Cover upload API enforces collaborator access
    Given a scenario-owned trip for the cover API
    And my cover API role is "<role>"
    When I submit cover upload API case "valid"
    Then the cover API returns <status> without changing the cover
    And the cover upload stored no new file
    Examples:
      | role     | status |
      | viewer   | 403    |
      | stranger | 404    |

  Scenario: Cover upload rollback keeps the old cover and removes the new file
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    When I force the cover cleanup transaction to roll back during an upload
    Then the cover API returns 500 without changing the cover
    And the rolled-back cover upload left no new file
    And the rolled-back cover file and row remain

  Scenario Outline: Anonymous cover writes return 401 and change nothing
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    And my cover API role is "anonymous"
    When I submit cover API case "<case>"
    Then the cover API returns 401 without changing the cover
    And the cover upload API returns 401 with code "unauthenticated"
    Examples:
      | case   |
      | valid  |
      | remove |

  Scenario: Anonymous cover upload returns 401 and stores nothing
    Given a scenario-owned trip for the cover API
    And my cover API role is "anonymous"
    When I submit cover upload API case "valid"
    Then the cover API returns 401 without changing the cover
    And the cover upload API returns 401 with code "unauthenticated"
    And the cover upload stored no new file

  Scenario: A cover exactly at the 12 MiB limit is stored once
    Given a scenario-owned trip for the cover API
    When I submit cover upload API case "exact-limit"
    Then the cover upload stored exactly one 12 MiB file

  Scenario Outline: Cached cover replay denies access lost after a successful write
    Given a scenario-owned trip for the cover API
    And a stored map cover owned by the cover API trip
    When I commit the keyed cover operation "<operation>"
    And my cover API role is "<role>"
    And I replay the exact committed cover request
    Then the cover replay returns <status> with code "<code>" and preserves the committed snapshot
    Examples:
      | operation | role     | status | code      |
      | select    | viewer   | 403    | forbidden |
      | select    | stranger | 404    | not_found |
      | remove    | viewer   | 403    | forbidden |
      | remove    | stranger | 404    | not_found |

  @cover-search
  Scenario Outline: Cover search GET validates access and queries
    When I request cover search case "<case>"
    Then the cover search response is <status>
    Examples:
      | case                 | status |
      | signed-out           | 401    |
      | cross-origin         | 403    |
      | destination-cross    | 403    |
      | empty                | 422    |
      | page-zero            | 422    |
      | page-above-cap       | 422    |
      | repeated             | 400    |
      | keyed                | 400    |
      | search               | 200    |
      | http-referer         | 200    |
      | page-two             | 200    |
      | destination          | 200    |

  @cover-search
  Scenario: A same-site page on another port cannot search with my session
    When a page on another localhost port runs cover and destination searches with my session
    Then the server refused every one of those searches with 403
    And my own cover and destination searches still return 200

  Scenario: Client cover upload ID safely replays
    Given a scenario-owned trip for the cover API
    When I replay a cover upload with its client ID
    Then the API cover is a stored upload without attribution
