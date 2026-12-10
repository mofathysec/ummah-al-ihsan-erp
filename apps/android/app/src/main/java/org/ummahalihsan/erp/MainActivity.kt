package org.ummahalihsan.erp

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.Session
import org.ummahalihsan.erp.ui.screens.LoginScreen
import org.ummahalihsan.erp.ui.screens.WorkspaceScreen
import org.ummahalihsan.erp.ui.theme.PrimaryTurquoise
import org.ummahalihsan.erp.ui.theme.UmmahAlIhsanFoundationTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        ApiClient.initialize(applicationContext)
        enableEdgeToEdge()
        setContent {
            UmmahAlIhsanFoundationTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    var session by remember { mutableStateOf<Session?>(null) }
                    var checking by remember { mutableStateOf(true) }
                    var notice by remember { mutableStateOf<String?>(null) }
                    notice?.let { message -> androidx.compose.material3.AlertDialog(onDismissRequest = { notice = null }, text = { androidx.compose.material3.Text(message) }, confirmButton = { androidx.compose.material3.TextButton(onClick = { notice = null }) { androidx.compose.material3.Text("إغلاق") } }) }
                    val scope = rememberCoroutineScope()

                    LaunchedEffect(Unit) {
                        scope.launch {
                            runCatching { ApiClient.getMe() }.onSuccess { session = it }.onFailure { notice = "تعذّر استرجاع الجلسة. " + it.message.orEmpty() }
                            checking = false
                        }
                    }

                    if (checking) {
                        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(color = PrimaryTurquoise)
                        }
                    } else if (session == null) {
                        LoginScreen(onLoggedIn = { newSession ->
                            session = newSession
                        })
                    } else {
                        WorkspaceScreen(session = session!!, onLogout = {
                            scope.launch {
                                runCatching { ApiClient.logout() }.onSuccess { session = null }.onFailure { notice = it.message }
                            }
                        })
                    }
                }
            }
        }
    }
}
