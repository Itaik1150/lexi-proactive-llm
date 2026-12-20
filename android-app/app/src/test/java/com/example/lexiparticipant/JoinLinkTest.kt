package com.example.lexiparticipant

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class JoinLinkTest {
    private val id = "64b7f0f0f0f0f0f0f0f0f0a1"

    @Test
    fun deepLinkYieldsTheExperimentId() {
        assertEquals(id, JoinLink.idFromDeepLink("lexi://join/$id"))
        assertEquals(id, JoinLink.idFromDeepLink("lexi://join/$id/"))
        assertEquals(id, JoinLink.idFromDeepLink("  lexi://join/$id  "))
    }

    @Test
    fun deepLinkIdIsNormalisedToLowerCase() {
        assertEquals(id, JoinLink.idFromDeepLink("lexi://join/${id.uppercase()}"))
    }

    @Test
    fun deepLinkRejectsAnythingElse() {
        assertNull(JoinLink.idFromDeepLink(null))
        assertNull(JoinLink.idFromDeepLink(""))
        assertNull(JoinLink.idFromDeepLink("lexi://join/"))
        assertNull(JoinLink.idFromDeepLink("lexi://join/abc"))
        assertNull(JoinLink.idFromDeepLink("lexi://join/${id}0"))                // 25 characters
        assertNull(JoinLink.idFromDeepLink("lexi://other/$id"))                  // wrong host
        assertNull(JoinLink.idFromDeepLink("http://join/$id"))                   // wrong scheme
        assertNull(JoinLink.idFromDeepLink("lexi://join/$id/extra"))             // trailing path
        assertNull(JoinLink.idFromDeepLink("lexi://join/$id?next=https://evil")) // query is not accepted
        assertNull(JoinLink.idFromDeepLink("lexi://join/${"g".repeat(24)}"))     // not hexadecimal
    }

    @Test
    fun pastedInvitationLinkAndWebLinkBothWork() {
        assertEquals(id, JoinLink.idFromPastedLink("https://lexi-server.example.com/join/$id"))
        assertEquals(id, JoinLink.idFromPastedLink("https://study.example.org/e/$id"))
        assertEquals(id, JoinLink.idFromPastedLink("https://study.example.org/e/$id/c/64b7f0f0f0f0f0f0f0f0f0b2"))
        assertEquals(id, JoinLink.idFromPastedLink("http://192.168.0.5:3000/e/$id"))
        assertEquals(id, JoinLink.idFromPastedLink("  https://study.example.org/join/$id  "))
    }

    @Test
    fun pastedLinkRejectsThingsThatAreNotExperimentLinks() {
        assertNull(JoinLink.idFromPastedLink(null))
        assertNull(JoinLink.idFromPastedLink(""))
        assertNull(JoinLink.idFromPastedLink("not a url"))
        assertNull(JoinLink.idFromPastedLink("ftp://host/e/$id"))
        assertNull(JoinLink.idFromPastedLink("https://host/other/$id"))
        assertNull(JoinLink.idFromPastedLink("https://host/e/abc"))
        assertNull(JoinLink.idFromPastedLink("https://host/e/${id}0"))
    }

    @Test
    fun theUrlTheAppLoadsIsBuiltFromTheBuildsOwnFrontendNeverFromPastedText() {
        assertEquals("https://app.example.org/e/$id", JoinLink.experimentUrl("https://app.example.org", id))
        assertEquals("https://app.example.org/e/$id", JoinLink.experimentUrl("https://app.example.org/", id))
        // a participant pasting a link on another host cannot redirect the app: only the id is used
        val pasted = "https://evil.example.com/join/$id"
        val built = JoinLink.experimentUrl("https://app.example.org", JoinLink.idFromPastedLink(pasted)!!)
        assertFalse(built.contains("evil"))
        assertTrue(built.startsWith("https://app.example.org/e/"))
    }

    @Test
    fun aNotificationTapOpensTheConversationBuiltFromValidatedIds() {
        val conv = "64b7f0f0f0f0f0f0f0f0f0b2"
        assertEquals(
            "https://app.example.org/e/$id/c/$conv",
            JoinLink.conversationUrl("https://app.example.org/", id, conv),
        )
        assertEquals(
            "https://app.example.org/e/$id/c/$conv",
            JoinLink.conversationUrl("https://app.example.org", id.uppercase(), conv.uppercase()),
        )
    }

    @Test
    fun aNotificationWithAMissingOrMalformedIdOpensNothing() {
        val conv = "64b7f0f0f0f0f0f0f0f0f0b2"
        assertNull(JoinLink.conversationUrl("https://app.example.org", null, conv))
        assertNull(JoinLink.conversationUrl("https://app.example.org", id, null))
        assertNull(JoinLink.conversationUrl("https://app.example.org", id, "abc"))
        assertNull(JoinLink.conversationUrl("https://app.example.org", "../evil", conv))
        assertNull(JoinLink.conversationUrl("https://app.example.org", id, "$conv/../x"))
    }

    @Test
    fun experimentIdValidation() {
        assertTrue(JoinLink.isExperimentId(id))
        assertTrue(JoinLink.isExperimentId(id.uppercase()))
        assertFalse(JoinLink.isExperimentId(null))
        assertFalse(JoinLink.isExperimentId(""))
        assertFalse(JoinLink.isExperimentId("$id\n"))
        assertFalse(JoinLink.isExperimentId("{\"\$ne\":\"\"}"))
    }

    // ── One-time code from the study site ──────────────────────────────────────

    private val code = "2DBCNCAF"

    @Test
    fun pairDeepLinkYieldsTheCodeInCapitals() {
        assertEquals(code, JoinLink.pairCodeFromDeepLink("lexi://pair/$code"))
        assertEquals(code, JoinLink.pairCodeFromDeepLink("lexi://pair/$code/"))
        assertEquals(code, JoinLink.pairCodeFromDeepLink("  lexi://pair/${code.lowercase()}  "))
    }

    @Test
    fun pairDeepLinkRejectsAnythingElse() {
        assertNull(JoinLink.pairCodeFromDeepLink(null))
        assertNull(JoinLink.pairCodeFromDeepLink(""))
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/"))
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/2DBCNCA"))                  // 7 characters
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/${code}X"))                 // 9 characters
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/2DBCNCA0"))                 // 0 is never in a code
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/2DBCNCAO"))                 // nor the letter O
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/2DBCNCAI"))                 // nor I, L, 1
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://join/$code"))                    // wrong host
        assertNull(JoinLink.pairCodeFromDeepLink("https://pair/$code"))                   // wrong scheme
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/$code/extra"))              // trailing path
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/$code?next=https://evil"))  // query is not accepted
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://pair/../e/abc"))
        // an experiment link is not a code link, and a code link is not an experiment link
        assertNull(JoinLink.pairCodeFromDeepLink("lexi://join/$id"))
        assertNull(JoinLink.idFromDeepLink("lexi://pair/$code"))
    }

    @Test
    fun aTypedCodeIgnoresCaseSpacesAndDashes() {
        assertEquals(code, JoinLink.pairCodeFromText(code))
        assertEquals(code, JoinLink.pairCodeFromText("2dbc ncaf"))
        assertEquals(code, JoinLink.pairCodeFromText(" 2DBC-NCAF "))
        assertNull(JoinLink.pairCodeFromText(null))
        assertNull(JoinLink.pairCodeFromText(""))
        assertNull(JoinLink.pairCodeFromText("2DBCNCA"))
        assertNull(JoinLink.pairCodeFromText("2DBCNCAF2"))
        assertNull(JoinLink.pairCodeFromText("2DBCNCA1"))
        assertNull(JoinLink.pairCodeFromText("2DBC/NCAF"))
        assertNull(JoinLink.pairCodeFromText("https://app.example.org/pair/$code"))
        assertNull(JoinLink.pairCodeFromText(id))
    }

    @Test
    fun thePairingPageIsBuiltFromTheBuildsOwnFrontendAndAValidatedCode() {
        assertEquals("https://app.example.org/pair/$code", JoinLink.pairUrl("https://app.example.org", code))
        assertEquals("https://app.example.org/pair/$code", JoinLink.pairUrl("https://app.example.org/", "2dbc ncaf"))
        assertNull(JoinLink.pairUrl("https://app.example.org", null))
        assertNull(JoinLink.pairUrl("https://app.example.org", "../e/$id"))
        assertNull(JoinLink.pairUrl("https://app.example.org", "$code/../../admin"))
        // the page the app opens for a code is one the app is allowed to show
        assertTrue(UrlPolicy.isAllowed(JoinLink.pairUrl("https://app.example.org", code), "https://app.example.org"))
    }
}
