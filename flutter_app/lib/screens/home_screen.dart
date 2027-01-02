import 'package:flutter/material.dart';
import '../services/api.dart';
import 'chat_screen.dart';
import 'notes_screen.dart';
import 'payroll_screen.dart';
import 'projects_screen.dart';

class HomeScreen extends StatefulWidget {
  final ValueChanged<int> onNavigate;
  const HomeScreen({super.key, required this.onNavigate});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  bool _loading = true;
  bool _attBusy = false;
  int _total = 0;
  int _inProg = 0;
  int _done = 0;
  int _overdue = 0;
  List<Map<String, dynamic>> _notices = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final tasks = await TaskMsApi.query('tasks', limit: 200);
      final notices = await TaskMsApi.query('notices', limit: 5);
      final today = DateTime.now().toIso8601String().substring(0, 10);
      int ip = 0, dn = 0, ov = 0;
      for (final t in tasks) {
        final st = (t['status'] ?? '').toString();
        final due = (t['due_date'] ?? '').toString();
        if (st == 'In Progress') ip++;
        if (st == 'Completed') dn++;
        if (due.isNotEmpty &&
            due.compareTo(today) < 0 &&
            st != 'Completed' &&
            st != 'Cancelled') {
          ov++;
        }
      }
      if (mounted) {
        setState(() {
          _total = tasks.length;
          _inProg = ip;
          _done = dn;
          _overdue = ov;
          _notices = notices;
        });
      }
    } catch (_) {
      // Keep UI usable offline
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _checkInOut(bool isOut) async {
    setState(() => _attBusy = true);
    try {
      await TaskMsApi.action(isOut ? 'clock_out' : 'clock_in');
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(isOut ? 'Checked Out successfully' : 'Checked In successfully')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _attBusy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final roleLabel = TaskMsApi.isSuperAdmin
        ? 'SUPER ADMIN'
        : TaskMsApi.role.toUpperCase();

    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              TaskMsApi.orgName,
              style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
            ),
            Text(
              '${TaskMsApi.fullName} · $roleLabel',
              style: const TextStyle(fontSize: 11.5, color: Color(0xFF64748B)),
            ),
          ],
        ),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Attendance Hero Card
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                gradient: const LinearGradient(
                  colors: [Color(0xFF142B4C), Color(0xFF2563EB)],
                ),
                borderRadius: BorderRadius.circular(18),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'TODAY ATTENDANCE',
                    style: TextStyle(color: Colors.white70, fontSize: 11, fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Namaste, ${TaskMsApi.fullName}',
                    style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: FilledButton.icon(
                          style: FilledButton.styleFrom(backgroundColor: const Color(0xFF10B981)),
                          onPressed: _attBusy ? null : () => _checkInOut(false),
                          icon: const Icon(Icons.login, size: 18),
                          label: const Text('Check In'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: OutlinedButton.icon(
                          style: OutlinedButton.styleFrom(
                            foregroundColor: Colors.white,
                            side: const BorderSide(color: Colors.white54),
                          ),
                          onPressed: _attBusy ? null : () => _checkInOut(true),
                          icon: const Icon(Icons.logout, size: 18),
                          label: const Text('Check Out'),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            // KPIs
            if (_loading)
              const Padding(
                padding: EdgeInsets.all(24),
                child: Center(child: CircularProgressIndicator()),
              )
            else
              GridView.count(
                crossAxisCount: 2,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.9,
                children: [
                  _kpi('Total Tasks', '$_total', const Color(0xFF2563EB)),
                  _kpi('In Progress', '$_inProg', const Color(0xFF0284C7)),
                  _kpi('Overdue', '$_overdue', const Color(0xFFE11D48)),
                  _kpi('Completed', '$_done', const Color(0xFF059669)),
                ],
              ),
            const SizedBox(height: 16),
            // Quick Modules
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ActionChip(
                  avatar: const Icon(Icons.workspaces_outline, size: 16),
                  label: const Text('Projects'),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const ProjectsScreen()),
                  ),
                ),
                ActionChip(
                  avatar: const Icon(Icons.chat_bubble_outline, size: 16),
                  label: const Text('Team Chat'),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const ChatScreen()),
                  ),
                ),
                ActionChip(
                  avatar: const Icon(Icons.sticky_note_2_outlined, size: 16),
                  label: const Text('Notes & Sticky'),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const NotesScreen()),
                  ),
                ),
                ActionChip(
                  avatar: const Icon(Icons.receipt_long_outlined, size: 16),
                  label: Text(TaskMsApi.role == 'admin' ? 'Payroll & Rent' : 'My Payslips'),
                  onPressed: () => Navigator.of(context).push(
                    MaterialPageRoute(builder: (_) => const PayrollScreen()),
                  ),
                ),
                ActionChip(
                  avatar: const Icon(Icons.folder_outlined, size: 16),
                  label: Text(TaskMsApi.role == 'admin' ? 'Staff Drive' : 'My Drive'),
                  onPressed: () => widget.onNavigate(3),
                ),
              ],
            ),
            if (_notices.isNotEmpty) ...[
              const SizedBox(height: 20),
              const Text(
                'Latest Notices',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 8),
              ..._notices.map(
                (n) => Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: const Icon(Icons.campaign_outlined, color: Color(0xFFD97706)),
                    title: Text(
                      (n['title'] ?? 'Notice').toString(),
                      style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
                    ),
                    subtitle: Text(
                      (n['message'] ?? '').toString(),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _kpi(String label, String val, Color color) => Card(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Text(
                val,
                style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: color),
              ),
              Text(label, style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
            ],
          ),
        ),
      );
}
