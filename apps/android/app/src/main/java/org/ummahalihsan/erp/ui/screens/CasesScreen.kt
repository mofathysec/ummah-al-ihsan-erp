package org.ummahalihsan.erp.ui.screens

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.List
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.CaseItem
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CasesScreen() {
    var cases by remember { mutableStateOf<List<CaseItem>>(emptyList()) }
    var searchQuery by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var selectedCase by remember { mutableStateOf<CaseItem?>(null) }
    var showFollowupDialog by remember { mutableStateOf(false) }
    var followupSummary by remember { mutableStateOf("") }
    var localDraftMessage by remember { mutableStateOf<String?>(null) }

    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    fun loadCases() {
        error = null
        loading = true
        scope.launch {
            runCatching {
                ApiClient.getCases()
            }.onSuccess {
                cases = it
                loading = false
            }.onFailure {
                error = it.localizedMessage
                loading = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadCases()
        val prefs = context.getSharedPreferences("ihsan_drafts", Context.MODE_PRIVATE)
        localDraftMessage = prefs.getString("last_followup_draft", null)
    }

    val filteredCases = cases.filter {
        it.number.contains(searchQuery, ignoreCase = true) ||
        it.fullName.contains(searchQuery, ignoreCase = true)
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("إدارة الحالات والمستفيدين", fontWeight = FontWeight.Bold, fontSize = 20.sp, color = DeepTurquoise)
                Text("متابعة المستفيدين والزيارات الميدانية", fontSize = 12.sp, color = TextSecondary)
            }
            Button(
                onClick = { loadCases() },
                colors = ButtonDefaults.buttonColors(containerColor = PrimaryTurquoise),
                shape = RoundedCornerShape(8.dp),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
            ) {
                Text("تحديث", fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
        }

        Spacer(modifier = Modifier.height(14.dp))

        IhsanTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            label = "بحث برقم الحالة أو اسم المستفيد...",
            leadingIcon = Icons.Default.Search,
            singleLine = true
        )

        if (localDraftMessage != null) {
            Spacer(modifier = Modifier.height(10.dp))
            Card(
                colors = CardDefaults.cardColors(containerColor = PrimaryBeige.copy(alpha = 0.2f)),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier.padding(12.dp).fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("مسودة زيارة ميدانية محفوظة محلياً:", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = DeepTurquoise)
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(localDraftMessage!!, fontSize = 12.sp, color = TextDark)
                    }
                    TextButton(onClick = {
                        val prefs = context.getSharedPreferences("ihsan_drafts", Context.MODE_PRIVATE)
                        prefs.edit().remove("last_followup_draft").apply()
                        localDraftMessage = null
                    }) {
                        Text("حذف", fontSize = 12.sp, color = ErrorColor)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(12.dp))

        when {
            loading -> Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PrimaryTurquoise)
            }
            error != null -> IhsanEmptyState(
                title = "تعذّر تحميل البيانات",
                description = error ?: "حدث خطأ غير متوقع أثناء الاتصال بالخادم.",
                icon = Icons.Default.List,
                actionText = "إعادة المحاولة",
                onAction = { loadCases() }
            )
            filteredCases.isEmpty() -> IhsanEmptyState(
                title = "لا توجد حالات مطابقة",
                description = "لم يتم العثور على حالات تطابق بحثك الحالي.",
                icon = Icons.Default.Person
            )
            else -> LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(filteredCases) { c ->
                    IhsanCard(
                        modifier = Modifier.clickable {
                            scope.launch { runCatching { ApiClient.getCase(c.id) }.onSuccess { selectedCase = it }.onFailure { error = it.message } }
                        }
                    ) {
                        Column(modifier = Modifier.padding(16.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(c.number, fontWeight = FontWeight.Bold, color = PrimaryTurquoise, fontSize = 15.sp)
                                IhsanStatusBadge(status = c.status)
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                            Text("المستفيد: ${c.fullName}", fontWeight = FontWeight.Bold, color = TextDark, fontSize = 16.sp)
                            if (!c.category.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text("التصنيف / المنطقة: ${c.category}", fontSize = 13.sp, color = TextSecondary)
                            }
                            if (!c.nextStep.isNullOrBlank()) {
                                Spacer(modifier = Modifier.height(4.dp))
                                Text("الخطوة التالية: ${c.nextStep}", fontSize = 13.sp, color = DeepTurquoise, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
            }
        }
    }

    if (selectedCase != null) {
        AlertDialog(
            onDismissRequest = { selectedCase = null },
            title = { Text("ملف الحالة: ${selectedCase!!.number}", color = DeepTurquoise, fontWeight = FontWeight.Bold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("اسم المستفيد: ${selectedCase!!.fullName}", fontWeight = FontWeight.Bold, color = TextDark)
                    Text("حالة الملف: ${selectedCase!!.status}")
                    if (!selectedCase!!.category.isNullOrBlank()) {
                        Text("المنطقة: ${selectedCase!!.category}")
                    }
                    selectedCase!!.nextStep?.let { Text("الخطوة القادمة: $it") }
                }
            },
            confirmButton = {
                IhsanButton(
                    text = "إضافة متابعة ميدانية",
                    onClick = { showFollowupDialog = true }
                )
            },
            dismissButton = {
                TextButton(onClick = { selectedCase = null }) {
                    Text("إغلاق", color = TextSecondary)
                }
            },
            containerColor = SurfaceColor,
            shape = RoundedCornerShape(16.dp)
        )
    }

    if (showFollowupDialog && selectedCase != null) {
        AlertDialog(
            onDismissRequest = { showFollowupDialog = false },
            title = { Text("تسجيل متابعة / زيارة ميدانية", fontWeight = FontWeight.Bold, color = DeepTurquoise) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("أدخل ملخص الزيارة والنتيجة والملاحظات لتخزينها كمسودة محلية:", fontSize = 13.sp, color = TextSecondary)
                    OutlinedTextField(
                        value = followupSummary,
                        onValueChange = { followupSummary = it },
                        label = { Text("ملخص الزيارة") },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    )
                }
            },
            confirmButton = {
                IhsanButton(
                    text = "حفظ المسودة",
                    onClick = {
                        val prefs = context.getSharedPreferences("ihsan_drafts", Context.MODE_PRIVATE)
                        prefs.edit().putString("last_followup_draft", "${selectedCase!!.number}: $followupSummary").apply()
                        localDraftMessage = "${selectedCase!!.number}: $followupSummary"
                        showFollowupDialog = false
                        selectedCase = null
                        followupSummary = ""
                    }
                )
            },
            dismissButton = {
                TextButton(onClick = { showFollowupDialog = false }) {
                    Text("إلغاء", color = TextSecondary)
                }
            },
            containerColor = SurfaceColor,
            shape = RoundedCornerShape(16.dp)
        )
    }
}
