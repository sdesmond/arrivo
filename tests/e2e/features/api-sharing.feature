@feat:api-sharing
Feature: Sharing, invitations, leaving and collaboration guards API
  Background:
    Given a scenario-owned checklist API item

  @sharing-api
  Scenario: Sharing API reads, UUID retry and independent-key retry preserve one invitation
    Given a registered recipient for the sharing API
    When I read the manager sharing API and picker
    Then the sharing picker contains the recipient
    When I create the sharing API invitation with "same" key
    And I retry the sharing API invitation with "same" key
    Then the sharing API returns 200 and preserves the invitation
    When I retry the sharing API invitation with "independent" key
    Then the sharing API returns 200 and preserves the invitation
    When I retry the sharing API invitation with "none" key
    Then the sharing API returns 200 and preserves the invitation
    When I read the manager sharing API and picker
    Then the sharing picker excludes the recipient

  @sharing-api
  Scenario Outline: Retired API invitation intents never revive
    Given a registered recipient for the sharing API
    When I create the sharing API invitation with "same" key
    And the sharing API invitation becomes "<state>"
    And I retry the sharing API invitation with "same" key
    Then the sharing API returns 200 and preserves the invitation
    When I retry the sharing API invitation with "independent" key
    Then the sharing API returns 409 and preserves the invitation
    When I retry the sharing API invitation with "none" key
    Then the sharing API returns 409 and preserves the invitation
    Examples:
      | state     |
      | rescinded |
      | dismissed |
      | declined  |
      | accepted  |

  @sharing-api
  Scenario Outline: Sharing API cached replay rechecks current manager access
    Given a registered recipient for the sharing API
    When I create the sharing API invitation with "same" key
    And my checklist API role is "<role>"
    And I retry the sharing API invitation with "same" key
    Then the sharing API returns <status> and preserves the invitation
    Examples:
      | role     | status |
      | editor   | 403    |
      | viewer   | 403    |
      | stranger | 404    |

  @sharing-api
  Scenario Outline: Sharing API rejects changed UUID and keyed intents
    Given a registered recipient for the sharing API
    When I create the sharing API invitation with "same" key
    And I reuse the sharing API intent with changed "<field>" and "<key>" key
    Then the sharing API returns 409 and preserves the invitation
    Examples:
      | field     | key         |
      | role      | same        |
      | role      | independent |
      | recipient | independent |
      | trip      | independent |

  @sharing-api
  Scenario Outline: Sharing API validates fields and typed domain rejections
    Given a registered recipient for the sharing API
    When I submit invalid sharing API case "<case>"
    Then the sharing API rejects with <status> and "<code>"
    Examples:
      | case     | status | code              |
      | role     | 422    | validation_failed |
      | id       | 422    | validation_failed |
      | username | 422    | validation_failed |
      | self     | 200    | self-invite       |
      | missing  | 200    | no-account        |

  @sharing-api
  Scenario: Pending alias evidence survives replacement of its invitation row
    Given a registered recipient for the sharing API
    When I create the sharing API invitation with "same" key
    And I resend the pending invitation using a fresh API UUID
    Then the fresh API UUID preserves the existing pending row
    When the sharing API pending alias is dismissed and replaced
    And I retry the sharing API invitation with "none" key
    Then the sharing API returns 409 and preserves the invitation

  @sharing-api @sharing-review
  Scenario Outline: Sharing GETs disclose nothing below manager access
    Given a registered recipient for the sharing API
    And my checklist API role is "<role>"
    When I request both sharing GET endpoints without manager access
    Then both sharing GET endpoints return <status> without rows
    Examples:
      | role     | status |
      | editor   | 403    |
      | viewer   | 403    |
      | stranger | 404    |

  @sharing-api @sharing-review
  Scenario: Simultaneous independent-key invitation retries persist one intent
    Given a registered recipient for the sharing API
    When I simultaneously create the same invitation UUID with independent keys
    Then one invitation intent and two keyed responses persist

  @sharing-api @sharing-review
  Scenario Outline: Manager demotion during trip lock contention rejects invitation work
    Given a registered recipient for the sharing API
    When manager demotion wins the trip lock before "<operation>" invitation work
    Then the sharing API returns 403 and preserves the invitation
    And denied invitation work stored no new replay evidence
    Examples:
      | operation |
      | create    |
      | replay    |

  @sharing-api @sharing-review
  Scenario: Deadline rolls back invitation and both replay records after all inserts
    Given a registered recipient for the sharing API
    And the sharing header replay insert is delayed after all writes
    When I create the invitation under the production request deadline
    Then deadline rollback leaves no invitation or replay evidence

  @sharing-api @sharing-review
  Scenario Outline: Invitation UUID evidence obeys retention and existing identity
    Given a registered recipient for the sharing API
    When I create the sharing API invitation with "same" key
    And sharing intent evidence is "<evidence>" with original invitation "<original>"
    And I retry the sharing API invitation with "none" key
    Then retention retry returns <status> with original invitation "<original>"
    Examples:
      | evidence | original | status |
      | expired  | present  | 409    |
      | expired  | deleted  | 200    |
      | swept    | present  | 409    |
      | swept    | deleted  | 200    |

  @sharing-api @contributor-batch
  Scenario: Contributor batch API applies a mixed batch once and replays it without duplicate writes
    Given a contributor batch API trip
    When I send the contributor batch "mixed" with "same" key
    Then the contributor batch API returns 200 and the mixed batch persisted
    When I send the contributor batch "mixed" with "same" key
    Then the contributor batch API returns 200 and the mixed batch persisted
    When I send the contributor batch "changed" with "same" key
    Then the contributor batch API returns 409 and the mixed batch persisted

  @sharing-api @contributor-batch
  Scenario: Contributor batch API accepts an empty batch as a no-op
    Given a contributor batch API trip
    When I send the contributor batch "empty" with "none" key
    Then the contributor batch API returns 200 without changing seats

  @sharing-api @contributor-batch
  Scenario Outline: Contributor batch API rejects invalid, guarded and stale batches without writes
    Given a contributor batch API trip
    When I send the contributor batch "<batch>" with "none" key
    Then the contributor batch API rejects with <status> and "<code>" without writes
    Examples:
      | batch          | status | code              |
      | oversized      | 422    | validation_failed |
      | duplicate      | 422    | validation_failed |
      | bad-type       | 422    | validation_failed |
      | bad-role       | 422    | validation_failed |
      | bad-uuid       | 422    | validation_failed |
      | creator        | 422    | validation_failed |
      | self           | 422    | validation_failed |
      | stale-role     | 409    | conflict          |
      | missing-target | 409    | conflict          |
      | foreign-target | 409    | conflict          |
      | rollback       | 409    | conflict          |

  @sharing-api @contributor-batch
  Scenario Outline: Contributor batch API denies callers below manager access
    Given a contributor batch API trip
    And my checklist API role is "<role>"
    When I send the contributor batch "mixed" with "none" key
    Then the contributor batch API rejects with <status> and "<code>" without writes
    Examples:
      | role     | status | code      |
      | editor   | 403    | forbidden |
      | viewer   | 403    | forbidden |
      | stranger | 404    | not_found |

  @sharing-api @contributor-batch
  Scenario Outline: Contributor batch API replay rechecks current manager access
    Given a contributor batch API trip
    When I send the contributor batch "mixed" with "same" key
    Then the contributor batch API returns 200 and the mixed batch persisted
    When my checklist API role is "<role>"
    And the contributor batch snapshot is refreshed
    And I send the contributor batch "mixed" with "same" key
    Then the contributor batch API rejects with <status> and "<code>" without writes
    Examples:
      | role     | status | code      |
      | editor   | 403    | forbidden |
      | stranger | 404    | not_found |

  @invitation-decisions-api
  Scenario: Accepting an invitation preserves an existing creator membership
    Given a "pending" invitation for the invitation decision API
    And the invitee already has a creator manager membership
    When I send the invitation decision "accept" with "same" key
    Then the invitation decision API returns 200 with "accepted"
    And the invitee remains a creator manager after acceptance
    When I send the invitation decision "accept" with "same" key
    Then the invitee remains a creator manager after acceptance

  @invitation-decisions-api
  Scenario: Invitation accept API adds the invitee once and replays a keyed retry
    Given a "pending" invitation for the invitation decision API
    When I send the invitation decision "accept" with "same" key
    Then the invitation decision API returns 200 with "accepted"
    And the invitation is "accepted" with 1 membership rows for its invitee
    When I send the invitation decision "accept" with "same" key
    Then the invitation decision API returns 200 with "accepted"
    And the invitation is "accepted" with 1 membership rows for its invitee
    When I send the invitation decision "decline" with "same" key
    Then the invitation decision API rejects with 409 and "conflict"
    And the invitation is "accepted" with 1 membership rows for its invitee

  @invitation-decisions-api
  Scenario: Invitation decline API retires the invitation without a membership
    Given a "pending" invitation for the invitation decision API
    When I send the invitation decision "decline" with "none" key
    Then the invitation decision API returns 200 with "declined"
    And the invitation is "declined" with 0 membership rows for its invitee

  @invitation-decisions-api
  Scenario Outline: Invitation decision API conceals a foreign invitation
    Given a "foreign" invitation for the invitation decision API
    When I send the invitation decision "<decision>" with "none" key
    Then the invitation decision API rejects with 404 and "not_found"
    And the invitation is "pending" with 0 membership rows for its invitee
    Examples:
      | decision |
      | accept   |
      | decline  |

  @invitation-decisions-api
  Scenario: Invitation decision API refuses an expired invitation
    Given a "expired" invitation for the invitation decision API
    When I send the invitation decision "accept" with "none" key
    Then the invitation decision API rejects with 409 and "conflict"
    And the invitation decision API message is "This invitation has expired."
    And the invitation is "pending" with 0 membership rows for its invitee

  @invitation-decisions-api
  Scenario: Invitation decision API refuses a retired invitation
    Given a "retired" invitation for the invitation decision API
    When I send the invitation decision "accept" with "none" key
    Then the invitation decision API rejects with 409 and "conflict"
    And the invitation decision API message is "This invitation was rescinded by the trip owner."
    And the invitation is "rescinded" with 0 membership rows for its invitee

  @invitation-lifecycle-api
  Scenario: Manager resends an expired invitation
    Given a "expired" invitation for the manager lifecycle API
    When I send the manager lifecycle "resend" request
    Then the manager lifecycle API returns 200 and "success"
    And the manager lifecycle invitation is "pending"

  @invitation-lifecycle-api
  Scenario: Manager retries a rescind with a key
    Given a "pending" invitation for the manager lifecycle API
    When I send the manager lifecycle "rescind" request
    Then the manager lifecycle API returns 200 and "success"
    When I send the manager lifecycle "rescind" request
    Then the manager lifecycle API returns 200 and "success"
    And the manager lifecycle invitation is "rescinded"

  @invitation-lifecycle-api
  Scenario: Manager retries dismissal after deletion
    Given a "declined" invitation for the manager lifecycle API
    When I send the manager lifecycle "dismiss" request
    Then the manager lifecycle API returns 200 and "success"
    When I send the manager lifecycle "dismiss" request
    Then the manager lifecycle API returns 200 and "success"
    And the manager lifecycle invitation is "deleted"

  @invitation-lifecycle-api
  Scenario: Manager cannot manage another trip's invitation
    Given a "foreign" invitation for the manager lifecycle API
    When I send the manager lifecycle "resend" request
    Then the manager lifecycle API returns 404 and "not_found"

  @invitation-lifecycle-api
  Scenario: Editor cannot manage invitations
    Given a "editor" invitation for the manager lifecycle API
    When I send the manager lifecycle "resend" request
    Then the manager lifecycle API returns 403 and "forbidden"

  @leave-trip-api
  Scenario Outline: A <role> leaves a shared trip through the API
    Given I am <article> <role> on "API Leave <role>" owned by "Bo Nilsen"
    And another editor is on the shared trip
    And the shared trip for the leave trip API
    When I send the leave trip API request with "none" key
    Then the leave trip API returns an empty 204
    And my membership on the leave trip API trip is "absent"
    And the remaining members keep their memberships

    Examples:
      | article | role   |
      | an      | editor |
      | a       | viewer |

  @leave-trip-api
  Scenario: A manager collaborator cannot leave through the API
    Given I am a manager on "API Leave Manager" owned by "Bo Nilsen"
    And the shared trip for the leave trip API
    When I send the leave trip API request with "none" key
    Then the leave trip API rejects with 422 and "validation_failed"
    And the leave trip API message is "Managers can't leave a trip."
    And my membership on the leave trip API trip is "present"

  @leave-trip-api
  Scenario: The trip creator cannot leave through the API
    Given I have an existing trip
    And the shared trip for the leave trip API
    When I send the leave trip API request with "none" key
    Then the leave trip API rejects with 422 and "validation_failed"
    And my membership on the leave trip API trip is "present"

  @leave-trip-api
  Scenario Outline: Departure from a trip with no membership is an identical empty success
    Given <trip> for the leave trip API
    When I send the leave trip API request with "<key>" key
    Then the leave trip API returns an empty 204

    Examples:
      | trip                          | key  |
      | a trip I am not on            | none |
      | a trip I am not on            | one  |
      | a missing trip                | none |
      | a missing trip                | one  |

  @leave-trip-api
  Scenario: A repeated or keyed departure succeeds without removing a later membership
    Given I am an editor on "API Leave Repeat" owned by "Bo Nilsen"
    And the shared trip for the leave trip API
    When I send the leave trip API request with "one" key
    Then the leave trip API returns an empty 204
    And my membership on the leave trip API trip is "absent"
    When I send the leave trip API request with "one" key
    Then the leave trip API returns an empty 204
    When I send the leave trip API request with "two" key
    Then the leave trip API returns an empty 204
    When I rejoin the leave trip API trip as an editor
    And I send the leave trip API request with "one" key
    Then the leave trip API returns an empty 204
    And my membership on the leave trip API trip is "present"
    When I send the leave trip API request with "three" key
    Then the leave trip API returns an empty 204
    And my membership on the leave trip API trip is "absent"

  @collaboration-guards-api
  Scenario Outline: Collaboration routes reject anonymous callers
    Given a "pending" invitation for the collaboration guards API
    And my collaboration guards role is "anonymous"
    When I call the collaboration guards "<operation>" route
    Then the collaboration guards API returns 401 and "unauthenticated"
    And the collaboration guards state is unchanged

    Examples:
      | operation     |
      | collaborators |
      | invitable     |
      | invite        |
      | batch         |
      | accept        |
      | decline       |
      | resend        |
      | rescind       |
      | dismiss       |
      | leave         |

  @collaboration-guards-api
  Scenario Outline: Collaboration write routes reject a cross-origin caller with a valid session
    Given a "pending" invitation for the collaboration guards API
    When I call the collaboration guards "<operation>" route from origin "https://evil.example"
    Then the collaboration guards API returns 403 and "forbidden"
    And the collaboration guards state is unchanged

    Examples:
      | operation |
      | invite    |
      | batch     |
      | accept    |
      | decline   |
      | resend    |
      | rescind   |
      | dismiss   |
      | leave     |

  @collaboration-guards-api
  Scenario Outline: Cached invitation lifecycle replay denies access lost after a successful write
    Given a "<state>" invitation for the collaboration guards API
    When I send the keyed collaboration guards "<operation>" request
    And my collaboration guards role is "<role>"
    And I replay the exact collaboration guards "<operation>" request
    Then the collaboration guards API returns <status> and "<code>"
    And the collaboration guards state is unchanged

    Examples:
      | operation | state    | role     | status | code      |
      | resend    | pending  | editor   | 403    | forbidden |
      | resend    | pending  | viewer   | 403    | forbidden |
      | resend    | pending  | stranger | 404    | not_found |
      | rescind   | pending  | editor   | 403    | forbidden |
      | rescind   | pending  | viewer   | 403    | forbidden |
      | rescind   | pending  | stranger | 404    | not_found |
      | dismiss   | declined | editor   | 403    | forbidden |
      | dismiss   | declined | viewer   | 403    | forbidden |
      | dismiss   | declined | stranger | 404    | not_found |

  @collaboration-guards-api
  Scenario Outline: A viewer or stranger cannot manage a pending invitation
    Given a "<state>" invitation for the collaboration guards API
    And my collaboration guards role is "<role>"
    When I call the collaboration guards "<operation>" route
    Then the collaboration guards API returns <status> and "<code>"
    And the collaboration guards state is unchanged

    Examples:
      | operation | state    | role     | status | code      |
      | resend    | pending  | viewer   | 403    | forbidden |
      | resend    | pending  | stranger | 404    | not_found |
      | rescind   | pending  | viewer   | 403    | forbidden |
      | rescind   | pending  | stranger | 404    | not_found |
      | dismiss   | declined | viewer   | 403    | forbidden |
      | dismiss   | declined | stranger | 404    | not_found |
