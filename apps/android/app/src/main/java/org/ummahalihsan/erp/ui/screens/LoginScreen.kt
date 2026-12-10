package org.ummahalihsan.erp.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import org.ummahalihsan.erp.R
import org.ummahalihsan.erp.data.ApiClient
import org.ummahalihsan.erp.data.DemoAccount
import org.ummahalihsan.erp.data.Session
import org.ummahalihsan.erp.ui.components.IhsanButton
import org.ummahalihsan.erp.ui.components.IhsanCard
import org.ummahalihsan.erp.ui.components.IhsanTextField
import org.ummahalihsan.erp.ui.components.IhsanTopAppBar
import org.ummahalihsan.erp.ui.theme.*

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LoginScreen(onLoggedIn: (Session) -> Unit) {
    var username by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    var demoAccounts by remember { mutableStateOf(emptyList<DemoAccount>()) }
    var demoError by remember { mutableStateOf<String?>(null) }
    var quickError by remember { mutableStateOf<String?>(null) }
    var showDemoSection by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        runCatching { ApiClient.demoAccounts() }
            .onSuccess { demoAccounts = it }
            .onFailure { demoError = "تعذّر تحميل حسابات الديمو: ${it.message}" }
    }

    Scaffold(
        topBar = {
            IhsanTopAppBar(
                title = "مؤسسة أمة الإحسان الخيرية",
                subtitle = "نظام التخطيط المؤسسي والعمليات الداخلية"
            )
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(LightTurquoise)
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Spacer(modifier = Modifier.height(16.dp))

                // Foundation Symbol / Logo
                Box(
                    modifier = Modifier
                        .size(96.dp)
                        .clip(RoundedCornerShape(24.dp))
                        .background(SurfaceColor),
                    contentAlignment = Alignment.Center
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.symbol),
                        contentDescription = "شعار المؤسسة",
                        modifier = Modifier.size(72.dp)
                    )
                }

                Spacer(modifier = Modifier.height(16.dp))

                Text(
                    text = "تسجيل دخول الموظفين والفرق",
                    style = MaterialTheme.typography.headlineMedium,
                    color = TextDark,
                    textAlign = TextAlign.Center
                )
                Spacer(modifier = Modifier.height(6.dp))
                Text(
                    text = "أهلاً بك في البوابة الرقمية الموحدة لإدارة الحالات والمشروعات والمالية",
                    style = MaterialTheme.typography.bodyMedium,
                    color = TextSecondary,
                    textAlign = TextAlign.Center
                )

                Spacer(modifier = Modifier.height(28.dp))

                // Main Login Card
                IhsanCard {
                    Column(modifier = Modifier.padding(20.dp)) {
                        Text(
                            text = "بيانات الاعتماد الوظيفية",
                            style = MaterialTheme.typography.titleMedium,
                            color = DeepTurquoise,
                            fontWeight = FontWeight.Bold
                        )
                        Spacer(modifier = Modifier.height(16.dp))

                        IhsanTextField(
                            value = username,
                            onValueChange = { username = it },
                            label = "اسم المستخدم أو البريد الإلكتروني",
                            leadingIcon = Icons.Default.Person,
                            singleLine = true
                        )

                        Spacer(modifier = Modifier.height(12.dp))

                        OutlinedTextField(
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("كلمة المرور") },
                            leadingIcon = { Icon(Icons.Default.Lock, contentDescription = null, tint = PrimaryTurquoise) },
                            trailingIcon = {
                                IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                    Icon(
                                        painter = painterResource(id = if (passwordVisible) android.R.drawable.ic_menu_view else android.R.drawable.ic_secure),
                                        contentDescription = "تبديل إظهار كلمة المرور",
                                        tint = TextSecondary
                                    )
                                }
                            },
                            visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                            singleLine = true,
                            shape = RoundedCornerShape(12.dp),
                            colors = OutlinedTextFieldDefaults.colors(
                                focusedBorderColor = PrimaryTurquoise,
                                unfocusedBorderColor = TextSecondary.copy(alpha = 0.4f),
                                focusedLabelColor = PrimaryTurquoise,
                                cursorColor = PrimaryTurquoise
                            ),
                            modifier = Modifier.fillMaxWidth()
                        )

                        if (errorMessage != null) {
                            Spacer(modifier = Modifier.height(12.dp))
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(ErrorColor.copy(alpha = 0.1f))
                                    .padding(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Icon(Icons.Default.Warning, contentDescription = null, tint = ErrorColor, modifier = Modifier.size(20.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(errorMessage!!, color = ErrorColor, fontSize = 13.sp)
                            }
                        }

                        Spacer(modifier = Modifier.height(20.dp))

                        IhsanButton(
                            text = "تسجيل الدخول",
                            onClick = {
                                if (username.isBlank() || password.isBlank()) {
                                    errorMessage = "يرجى إدخال اسم المستخدم وكلمة المرور بدقة."
                                    return@IhsanButton
                                }
                                loading = true
                                errorMessage = null
                                scope.launch {
                                    runCatching {
                                        ApiClient.login(username.trim(), password)
                                    }.onSuccess { session ->
                                        loading = false
                                        onLoggedIn(session)
                                    }.onFailure { e ->
                                        loading = false
                                        errorMessage = e.localizedMessage ?: "تعذّر تسجيل الدخول. تحقق من الاتصال."
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                            loading = loading
                        )
                    }
                }

                Spacer(modifier = Modifier.height(24.dp))

                // Demo Accounts Accordion / Section
                IhsanCard {
                    Column(modifier = Modifier.padding(16.dp)) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Default.Build, contentDescription = null, tint = DeepTurquoise, modifier = Modifier.size(20.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("حسابات العرض السريع (Demo Accounts)", fontWeight = FontWeight.Bold, color = DeepTurquoise, fontSize = 15.sp)
                            }
                            TextButton(onClick = { showDemoSection = !showDemoSection }) {
                                Text(if (showDemoSection) "إخفاء" else "إظهار", color = PrimaryTurquoise)
                            }
                        }

                        AnimatedVisibility(visible = showDemoSection) {
                            Column(modifier = Modifier.padding(top = 8.dp)) {
                                demoError?.let {
                                    Text(it, color = ErrorColor, fontSize = 13.sp, modifier = Modifier.padding(bottom = 8.dp))
                                }
                                quickError?.let {
                                    Text(it, color = ErrorColor, fontSize = 13.sp, modifier = Modifier.padding(bottom = 8.dp))
                                }
                                if (demoAccounts.isEmpty() && demoError == null) {
                                    Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                                        CircularProgressIndicator(modifier = Modifier.size(24.dp), color = PrimaryTurquoise)
                                    }
                                }
                                demoAccounts.forEach { account ->
                                    OutlinedButton(
                                        enabled = !loading,
                                        onClick = {
                                            loading = true
                                            quickError = null
                                            scope.launch {
                                                runCatching { ApiClient.demoLogin(account.id) }
                                                    .onSuccess(onLoggedIn)
                                                    .onFailure { quickError = "تعذّر الدخول التجريبي: ${it.message}" }
                                                loading = false
                                            }
                                        },
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .padding(vertical = 4.dp),
                                        shape = RoundedCornerShape(10.dp),
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = DeepTurquoise)
                                    ) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(account.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                            Box(
                                                modifier = Modifier
                                                    .clip(RoundedCornerShape(6.dp))
                                                    .background(PrimaryTurquoise.copy(alpha = 0.1f))
                                                    .padding(horizontal = 8.dp, vertical = 2.dp)
                                            ) {
                                                Text(account.label, color = PrimaryTurquoise, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                Spacer(modifier = Modifier.height(24.dp))
            }
        }
    }
}
