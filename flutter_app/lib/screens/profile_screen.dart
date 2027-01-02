import 'package:flutter/material.dart';
import '../main.dart';
import '../services/api.dart';
import 'chat_screen.dart';
import 'notes_screen.dart';
import 'payroll_screen.dart';
import 'projects_screen.dart';
import 'super_admin_screen.dart';
import 'team_users_screen.dart';
import 'attendance_screen.dart';
import 'notices_screen.dart';
import '../widgets/ota_update_dialog.dart';

class ProfileScreen extends StatelessWidget {
  final VoidCallback onLogout;
  const ProfileScreen({super.key, required this.onLogout});

  Future<void> _changePin(BuildContext context) async {
    final ctrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Set / Change 6-Digit PIN'),
        content: TextField(
          controller: ctrl,
          keyboardType: TextInputType.number,
          maxLength: 6,
          obscureText: true,
          decoration: const InputDecoration(
            labelText: 'New 6-Digit Quick PIN',
            counterText: '',
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save PIN')),
        ],
      ),
    );
    if (ok == true && ctrl.text.replaceAll(RegExp(r'\D'), '').length == 6) {
      try {
        await TaskMsApi.setAppPin(ctrl.text.replaceAll(RegExp(r'\D'), ''));
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(content: Text('6-digit Quick PIN updated!')),
          );
        }
      } catch (e) {
        if (context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
          );
        }
      }
    }
  }

  Future<void> _checkOta(BuildContext context) async {
    await OtaUpdateDialog.checkAndShow(context, manual: true);
  }

  @override
  Widget build(BuildContext context) {
    final roleBadge = TaskMsApi.isSuperAdmin
        ? 'SUPER ADMIN'
        : TaskMsApi.role.toUpperCase();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Account & Settings', style: TextStyle(fontWeight: FontWeight.w800)),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 28,
                    backgroundColor: Theme.of(context).colorScheme.primary,
                    child: Text(
                      TaskMsApi.fullName.isNotEmpty
                          ? TaskMsApi.fullName[0].toUpperCase()
                          : 'U',
                      style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800),
                    ),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(TaskMsApi.fullName, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                        Text('${TaskMsApi.userCode} · $roleBadge', style: const TextStyle(fontSize: 12.5, color: Color(0xFF64748B))),
                        Text(TaskMsApi.orgName, style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.primary)),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          if (TaskMsApi.isSuperAdmin) ...[
            Card(
              color: const Color(0xFF142B4C),
              child: ListTile(
                leading: const Icon(Icons.admin_panel_settings, color: Colors.amber),
                title: const Text('Super Admin Console', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800)),
                subtitle: const Text('Companies, 9 Quotas, 15 Modules & Global Users', style: TextStyle(color: Colors.white70, fontSize: 12)),
                trailing: const Icon(Icons.chevron_right, color: Colors.white),
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SuperAdminScreen())),
              ),
            ),
            const SizedBox(height: 12),
          ],
          // 4 Material Themes
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text('Material Theme (4 Styles)', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 14)),
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: List.generate(kMaterialThemes.length, (i) {
                      final t = kMaterialThemes[i];
                      return ChoiceChip(
                        label: Text(t.name),
                        avatar: CircleAvatar(backgroundColor: t.seed, radius: 7),
                        selected: TaskMsApi.themeIndex == i,
                        onSelected: (_) => GlobalEraTaskMsApp.of(context)?.switchTheme(i),
                      );
                    }),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          Card(
            child: Column(
              children: [
                ListTile(
                  leading: const Icon(Icons.workspaces_outline),
                  title: const Text('Workspaces & Projects'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProjectsScreen())),
                ),
                if (TaskMsApi.role == 'admin' || TaskMsApi.role == 'manager') ...[
                  const Divider(height: 1),
                  ListTile(
                    leading: const Icon(Icons.groups_outlined),
                    title: const Text('Team & Users Management'),
                    subtitle: const Text('Add staff, duty hours, roles & profiles', style: TextStyle(fontSize: 11.5)),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const TeamUsersScreen())),
                  ),
                ],
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.fingerprint),
                  title: const Text('Attendance & Leave Requests'),
                  subtitle: const Text('Check-in/out, history & leave approvals', style: TextStyle(fontSize: 11.5)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AttendanceScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.campaign_outlined),
                  title: const Text('Notices Board'),
                  subtitle: const Text('View & publish colored notices', style: TextStyle(fontSize: 11.5)),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NoticesScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.chat_bubble_outline),
                  title: const Text('Team Chat & Messages'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ChatScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.sticky_note_2_outlined),
                  title: const Text('Notes, Sticky & Voice Notes'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotesScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.receipt_long_outlined),
                  title: Text(TaskMsApi.role == 'admin' ? 'Payroll & Rent' : 'My Payslips'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const PayrollScreen())),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.pin_outlined),
                  title: const Text('Set / Change 6-Digit Quick PIN'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _changePin(context),
                ),
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.system_update_outlined),
                  title: const Text('Check for App Update (OTA)'),
                  subtitle: Text('v${TaskMsApi.appVersion} (build ${TaskMsApi.appBuildNumber})'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => _checkOta(context),
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          SizedBox(
            height: 48,
            child: OutlinedButton.icon(
              style: OutlinedButton.styleFrom(
                foregroundColor: const Color(0xFFE11D48),
                side: const BorderSide(color: Color(0xFFFECDD3)),
              ),
              onPressed: () async {
                await TaskMsApi.logout();
                onLogout();
              },
              icon: const Icon(Icons.logout),
              label: const Text('Sign Out', style: TextStyle(fontWeight: FontWeight.w700)),
            ),
          ),
        ],
      ),
    );
  }
}
