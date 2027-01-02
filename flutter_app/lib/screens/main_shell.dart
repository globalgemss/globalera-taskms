import 'package:flutter/material.dart';
import '../services/api.dart';
import '../widgets/ota_update_dialog.dart';
import 'home_screen.dart';
import 'tasks_screen.dart';
import 'chat_screen.dart';
import 'drive_screen.dart';
import 'notes_screen.dart';
import 'payroll_screen.dart';
import 'profile_screen.dart';

class MainShell extends StatefulWidget {
  final VoidCallback onLogout;
  const MainShell({super.key, required this.onLogout});

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> {
  int _idx = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _autoCheckUpdate());
  }

  Future<void> _autoCheckUpdate() async {
    await OtaUpdateDialog.checkAndShow(context, manual: false);
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    final screens = <Widget>[
      HomeScreen(onNavigate: (i) => setState(() => _idx = i)),
      const TasksScreen(),
      if (isAdmin) const PayrollScreen() else const ChatScreen(),
      const DriveScreen(),
      ProfileScreen(onLogout: widget.onLogout),
    ];

    final navItems = <NavigationDestination>[
      NavigationDestination(
        icon: const Icon(Icons.dashboard_outlined),
        selectedIcon: const Icon(Icons.dashboard),
        label: TaskMsApi.role == 'staff' ? 'My Day' : 'Home',
      ),
      const NavigationDestination(
        icon: Icon(Icons.checklist_outlined),
        selectedIcon: Icon(Icons.checklist),
        label: 'Tasks',
      ),
      isAdmin
          ? const NavigationDestination(
              icon: Icon(Icons.account_balance_wallet_outlined),
              selectedIcon: Icon(Icons.account_balance_wallet),
              label: 'Payroll',
            )
          : const NavigationDestination(
              icon: Icon(Icons.chat_bubble_outline),
              selectedIcon: Icon(Icons.chat_bubble),
              label: 'Chat',
            ),
      NavigationDestination(
        icon: const Icon(Icons.folder_outlined),
        selectedIcon: const Icon(Icons.folder),
        label: isAdmin ? 'Drive' : 'My Drive',
      ),
      const NavigationDestination(
        icon: Icon(Icons.person_outline),
        selectedIcon: Icon(Icons.person),
        label: 'Profile',
      ),
    ];

    return Scaffold(
      body: IndexedStack(index: _idx, children: screens),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _idx,
        onDestinationSelected: (i) => setState(() => _idx = i),
        destinations: navItems,
      ),
      floatingActionButton: _idx == 0 && !isAdmin
          ? FloatingActionButton.small(
              heroTag: 'notes_fab',
              tooltip: 'Notes & Sticky',
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const NotesScreen()),
              ),
              child: const Icon(Icons.sticky_note_2_outlined),
            )
          : null,
    );
  }
}
