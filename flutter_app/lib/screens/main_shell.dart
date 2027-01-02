import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api.dart';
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
    try {
      final info = await TaskMsApi.checkOtaUpdate();
      final remoteBuild = int.tryParse('${info['build_number'] ?? 0}') ?? 0;
      if (remoteBuild <= TaskMsApi.appBuildNumber || !mounted) return;
      final force = info['force_update'] == true;
      final version = '${info['version'] ?? ''}';
      final url = '${info['apk_url'] ?? ''}';
      final notes = '${info['release_notes'] ?? ''}';
      showDialog(
        context: context,
        barrierDismissible: !force,
        builder: (ctx) => PopScope(
          canPop: !force,
          child: AlertDialog(
            title: Text(force ? 'Required Update: v$version' : 'Update Available: v$version'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Current: v${TaskMsApi.appVersion} → New: v$version',
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                ),
                if (notes.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(notes, style: const TextStyle(fontSize: 13)),
                ],
                const SizedBox(height: 10),
                const Text('Download link:', style: TextStyle(fontSize: 11.5, color: Colors.grey)),
                SelectableText(url, style: const TextStyle(fontSize: 11.5, color: Colors.blue)),
              ],
            ),
            actions: [
              if (!force)
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('Later'),
                ),
              FilledButton.icon(
                onPressed: () {
                  Clipboard.setData(ClipboardData(text: url));
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('APK download link copied! Open in browser to install.')),
                  );
                  if (!force) Navigator.pop(ctx);
                },
                icon: const Icon(Icons.download, size: 18),
                label: const Text('Copy Download Link'),
              ),
            ],
          ),
        ),
      );
    } catch (_) {
      // Silent ignore when offline
    }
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
