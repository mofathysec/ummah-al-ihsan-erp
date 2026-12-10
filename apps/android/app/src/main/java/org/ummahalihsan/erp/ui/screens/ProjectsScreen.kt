package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.ProjectItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@Composable
fun ProjectsScreen() {
    var projects by remember { mutableStateOf<List<ProjectItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun loadProjects() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getProjects()
            }.onSuccess {
                projects = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadProjects()
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("المشروعات والتمويل", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("متابعة المشروعات التنموية والخيرية", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadProjects() },
                colors = ButtonDefaults.buttonColors(containerColor = PrimaryTurquoise),
                shape = androidx.compose.foundation.shape.RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
            ) {
                Text("تحديث", fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        when {
            loading -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PrimaryTurquoise)
            }
            error != null -> IhsanEmptyState(
                title = "تعذّر تحميل المشروعات",
                description = error ?: "حدث خطأ أثناء الاتصال بالخادم.",
                icon = Icons.Default.CheckCircle,
                actionText = "إعادة المحاولة",
                onAction = { loadProjects() }
            )
            projects.isEmpty() -> IhsanEmptyState(
                title = "لا توجد مشروعات مسجلة",
                description = "لم يتم العثور على مشروعات نشطة حالياً في النظام.",
                icon = Icons.Default.CheckCircle
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(projects) { p ->
                    IhsanCard {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(p.name, fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 16.sp, modifier = Modifier.weight(1f))
                                Text(p.code, fontWeight = FontWeight.Bold, color = PrimaryTurquoise, fontSize = 14.sp)
                            }
                            if (!p.status.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(8.dp))
                                IhsanStatusBadge(status = p.status)
                            }
                        }
                    }
                }
            }
        }
    }
}
