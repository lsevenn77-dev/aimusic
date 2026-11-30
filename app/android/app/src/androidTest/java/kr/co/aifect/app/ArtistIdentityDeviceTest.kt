package kr.co.aifect.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class ArtistIdentityDeviceTest {
 @get:Rule val ui=createComposeRule()

 @Test fun rosterKeepsRolesAndSuppressesWithdrawnProfile(){
  val owner=payload("name" to "모집자","user_id" to "host","profile_id" to "host-profile","recruiter" to true,"roles" to JSONArray(listOf("서술")))
  val past=payload("name" to "탈퇴한 회원","withdrawn" to 1,"roles" to JSONArray(listOf("기관사")))
  val c=payload("recruiter" to owner,"participants" to JSONArray(listOf(owner,past)))
  lateinit var m:MusicModel
  ui.runOnIdle {
   Endpoint.configureTest("http://127.0.0.1:99")
   m=MusicModel(ApplicationProvider.getApplicationContext())
  }
  ui.setContent{MaterialTheme{CollaborationCredits(m,c,"dubbing","work")}}
  ui.onNodeWithText("기관사",useUnmergedTree=true).assertIsDisplayed()
  ui.onNodeWithText("탈퇴한 회원",useUnmergedTree=true).assertIsDisplayed()
  ui.onAllNodes(hasClickAction()).assertCountEquals(1)
  assertTrue(CurrentNavigation.workspaceRoute("artist/id?edit=profile"))
  assertTrue(CurrentNavigation.workspaceRoute("profile-artists/id?edit=new"))
  val row=ReferenceWork(dubbing=payload("owner_id" to "host","collaboration" to c))
  assertFalse(row.canManage("other"));assertTrue(row.canManage("host"))
 }
}
