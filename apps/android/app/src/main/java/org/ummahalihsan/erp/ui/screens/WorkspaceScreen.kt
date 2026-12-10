package org.ummahalihsan.erp.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.ummahalihsan.erp.data.Session
import org.ummahalihsan.erp.ui.components.*
import org.ummahalihsan.erp.ui.theme.*

enum class WorkspaceTab {
    DASHBOARD, CASES, PROJECTS, FINANCE, MORE
}

enum class ModuleType {
    DASHBOARD, CASES, FUNDRAISING, FINANCE, OPERATIONS, PROJECTS, HR, STAFF
}

data class DashboardModuleInfo(
    val type: ModuleType,
    val title: String,
    val icon: ImageVector
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WorkspaceScreen(session: Session, onLogout: () -> Unit) {
    var currentTab by remember { mutableStateOf(WorkspaceTab.DASHBOARD) }
    var activeModuleOverride by remember { mutableStateOf<ModuleType?>(null) }

    Scaffold(
        topBar = {
            IhsanTopAppBar(
                title = "مؤسسة أمة الإحسان",
                subtitle = "${session.user.name} • ${session.user.role}",
                actions = {
                    IconButton(onClick = onLogout) {
                        Icon(Icons.Default.ExitToApp, contentDescription = "تسجيل الخروج", tint = SurfaceColor)
                    }
                }
            )
        },
        bottomBar = {
            NavigationBar(
                containerColor = SurfaceColor,
                tonalElevation = 8.dp
            ) {
                NavigationBarItem(
                    selected = currentTab == WorkspaceTab.DASHBOARD && activeModuleOverride == null,
                    onClick = { currentTab = WorkspaceTab.DASHBOARD; activeModuleOverride = null },
                    icon = { Icon(Icons.Default.Home, contentDescription = null) },
                    label = { Text("الرئيسية", fontWeight = FontWeight.Bold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = PrimaryTurquoise,
                        selectedTextColor = PrimaryTurquoise,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextSecondary
                    )
                )
                NavigationBarItem(
                    selected = currentTab == WorkspaceTab.CASES || activeModuleOverride == ModuleType.CASES,
                    onClick = { currentTab = WorkspaceTab.CASES; activeModuleOverride = null },
                    icon = { Icon(Icons.Default.Person, contentDescription = null) },
                    label = { Text("الحالات", fontWeight = FontWeight.Bold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = PrimaryTurquoise,
                        selectedTextColor = PrimaryTurquoise,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextSecondary
                    )
                )
                NavigationBarItem(
                    selected = currentTab == WorkspaceTab.PROJECTS || activeModuleOverride == ModuleType.PROJECTS,
                    onClick = { currentTab = WorkspaceTab.PROJECTS; activeModuleOverride = null },
                    icon = { Icon(Icons.Default.CheckCircle, contentDescription = null) },
                    label = { Text("المشروعات", fontWeight = FontWeight.Bold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = PrimaryTurquoise,
                        selectedTextColor = PrimaryTurquoise,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextSecondary
                    )
                )
                NavigationBarItem(
                    selected = currentTab == WorkspaceTab.FINANCE || activeModuleOverride == ModuleType.FINANCE,
                    onClick = { currentTab = WorkspaceTab.FINANCE; activeModuleOverride = null },
                    icon = { Icon(Icons.Default.ShoppingCart, contentDescription = null) },
                    label = { Text("المالية", fontWeight = FontWeight.Bold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = PrimaryTurquoise,
                        selectedTextColor = PrimaryTurquoise,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextSecondary
                    )
                )
                NavigationBarItem(
                    selected = currentTab == WorkspaceTab.MORE,
                    onClick = { currentTab = WorkspaceTab.MORE; activeModuleOverride = null },
                    icon = { Icon(Icons.Default.Menu, contentDescription = null) },
                    label = { Text("المزيد", fontWeight = FontWeight.Bold) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = PrimaryTurquoise,
                        selectedTextColor = PrimaryTurquoise,
                        unselectedIconColor = TextSecondary,
                        unselectedTextColor = TextSecondary
                    )
                )
            }
        }
    ) { padding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .background(LightTurquoise)
        ) {
            when {
                activeModuleOverride == ModuleType.CASES || currentTab == WorkspaceTab.CASES -> CasesScreen()
                activeModuleOverride == ModuleType.PROJECTS || currentTab == WorkspaceTab.PROJECTS -> ProjectsScreen()
                activeModuleOverride == ModuleType.FINANCE || currentTab == WorkspaceTab.FINANCE -> FinanceScreen()
                activeModuleOverride == ModuleType.FUNDRAISING -> FundraisingScreen()
                activeModuleOverride == ModuleType.OPERATIONS -> OperationsScreen()
                activeModuleOverride == ModuleType.HR -> HrScreen()
                activeModuleOverride == ModuleType.STAFF -> StaffScreen()
                currentTab == WorkspaceTab.MORE -> MoreModulesScreen(
                    onSelectModule = { mod -> activeModuleOverride = mod }
                )
                else -> DashboardContent(
                    session = session,
                    onNavigateToModule = { mod ->
                        when (mod) {
                            ModuleType.CASES -> currentTab = WorkspaceTab.CASES
                            ModuleType.PROJECTS -> currentTab = WorkspaceTab.PROJECTS
                            ModuleType.FINANCE -> currentTab = WorkspaceTab.FINANCE
                            else -> activeModuleOverride = mod
                        }
                    }
                )
            }
        }
    }
}

@Composable
fun DashboardContent(session: Session, onNavigateToModule: (ModuleType) -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Welcome & Status Card
        IhsanCard {
            Column(modifier = Modifier.padding(20.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("مرحباً بك، ${session.user.name}", style = MaterialTheme.typography.titleLarge, color = DeepTurquoise)
                        Spacer(modifier = Modifier.height(2.dp))
                        Text("الصلاحية: ${session.user.role}", style = MaterialTheme.typography.bodyMedium, color = TextSecondary)
                    }
                    IhsanStatusBadge(status = if (session.user.active) "نشط بالعمل" else "غير متصل")
                }
            }
        }

        // Attention Banner ("محتاج إجراء مني")
        Card(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(16.dp),
            colors = CardDefaults.cardColors(containerColor = PrimaryBeige.copy(alpha = 0.25f))
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(PrimaryBeige),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.Warning, contentDescription = null, tint = TextDark)
                }
                Spacer(modifier = Modifier.width(14.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text("محتاج إجراء مني", fontWeight = FontWeight.Bold, color = TextDark, fontSize = 15.sp)
                    Spacer(modifier = Modifier.height(2.dp))
                    Text("لديك حالتان بانتظار استكمال الزيارة الميدانية وتحديث المسودات.", fontSize = 13.sp, color = TextSecondary)
                }
            }
        }

        // Key Metrics Grid
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            IhsanMetricCard(
                title = "الحالات النشطة",
                value = "142",
                subtitle = "+12 هذا الشهر",
                icon = Icons.Default.Person,
                accentColor = PrimaryTurquoise,
                modifier = Modifier.weight(1f)
            )
            IhsanMetricCard(
                title = "المشروعات الجارية",
                value = "18",
                subtitle = "موزعة على 5 محافظات",
                icon = Icons.Default.CheckCircle,
                accentColor = DeepTurquoise,
                modifier = Modifier.weight(1f)
            )
        }

        // Quick Navigation / Modules Grid
        Text("وحدات النظام الأساسية", style = MaterialTheme.typography.titleMedium, color = DeepTurquoise, fontWeight = FontWeight.Bold)

        val quickModules = listOf(
            DashboardModuleInfo(ModuleType.CASES, "إدارة الحالات", Icons.Default.Person),
            DashboardModuleInfo(ModuleType.PROJECTS, "المشروعات", Icons.Default.CheckCircle),
            DashboardModuleInfo(ModuleType.FINANCE, "المالية والخزائن", Icons.Default.ShoppingCart),
            DashboardModuleInfo(ModuleType.FUNDRAISING, "تنمية الموارد", Icons.Default.Favorite),
            DashboardModuleInfo(ModuleType.OPERATIONS, "العمليات", Icons.Default.Build),
            DashboardModuleInfo(ModuleType.HR, "الموارد البشرية", Icons.Default.AccountBox),
            DashboardModuleInfo(ModuleType.STAFF, "دليل الموظفين", Icons.Default.Face)
        )

        LazyVerticalGrid(
            columns = GridCells.Fixed(2),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.height(280.dp)
        ) {
            items(quickModules) { mod ->
                IhsanCard(
                    modifier = Modifier.clickable { onNavigateToModule(mod.type) }
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .size(48.dp)
                                .clip(RoundedCornerShape(12.dp))
                                .background(LightTurquoise),
                            contentAlignment = Alignment.Center
                        ) {
                            Icon(mod.icon, contentDescription = null, tint = PrimaryTurquoise, modifier = Modifier.size(24.dp))
                        }
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(mod.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextDark, maxLines = 1)
                    }
                }
            }
        }
    }
}

@Composable
fun MoreModulesScreen(onSelectModule: (ModuleType) -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("جميع وحدات وأقسام النظام", style = MaterialTheme.typography.titleLarge, color = DeepTurquoise)
        Spacer(modifier = Modifier.height(4.dp))

        val allModules = listOf(
            DashboardModuleInfo(ModuleType.CASES, "إدارة الحالات والمستفيدين", Icons.Default.Person),
            DashboardModuleInfo(ModuleType.PROJECTS, "المشروعات والتمويل", Icons.Default.CheckCircle),
            DashboardModuleInfo(ModuleType.FINANCE, "المالية والخزائن", Icons.Default.ShoppingCart),
            DashboardModuleInfo(ModuleType.FUNDRAISING, "تنمية الموارد والإيصالات", Icons.Default.Favorite),
            DashboardModuleInfo(ModuleType.OPERATIONS, "العمليات والمصروفات", Icons.Default.Build),
            DashboardModuleInfo(ModuleType.HR, "الموارد البشرية والإجازات", Icons.Default.AccountBox),
            DashboardModuleInfo(ModuleType.STAFF, "دليل الموظفين", Icons.Default.Face)
        )

        allModules.forEach { mod ->
            IhsanCard(
                modifier = Modifier.clickable { onSelectModule(mod.type) }
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(40.dp)
                            .clip(RoundedCornerShape(10.dp))
                            .background(LightTurquoise),
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(mod.icon, contentDescription = null, tint = PrimaryTurquoise, modifier = Modifier.size(20.dp))
                    }
                    Spacer(modifier = Modifier.width(16.dp))
                    Text(mod.title, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextDark)
                }
            }
        }
    }
}
