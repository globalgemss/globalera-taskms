import 'package:flutter/material.dart';
import '../services/api.dart';

class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key});

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabs;
  bool _loading = true;
  bool _busy = false;
  List<Map<String, dynamic>> _units = [];
  List<Map<String, dynamic>> _records = [];
  List<Map<String, dynamic>> _leaves = [];

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: 2, vsync: this);
    _load();
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await Future.wait([
        TaskMsApi.query('business_units', limit: 30),
        TaskMsApi.query('attendance', limit: 60).catchError((_) => <Map<String, dynamic>>[]),
        TaskMsApi.query('leave_requests', limit: 60).catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (mounted) {
        setState(() {
          _units = res[0];
          _records = res[1];
          _leaves = res[2];
        });
      }
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _clock(String action) async {
    final unitId = _units.isNotEmpty ? _units.first['id'].toString() : '';
    if (unitId.isEmpty) {
      _toast('No workspace found');
      return;
    }
    setState(() => _busy = true);
    try {
      await TaskMsApi.action(action, {'unit_id': unitId});
      _toast(action == 'clock_in' ? 'Checked In!' : 'Checked Out! (Timers paused)');
      await _load();
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _requestLeave() async {
    final unitId = _units.isNotEmpty ? _units.first['id'].toString() : '';
    if (unitId.isEmpty) return;
    String leaveType = 'Casual';
    final today = DateTime.now().toIso8601String().substring(0, 10);
    final startCtrl = TextEditingController(text: today);
    final endCtrl = TextEditingController(text: today);
    final reasonCtrl = TextEditingController();

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Request Leave'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: leaveType,
                  decoration: const InputDecoration(labelText: 'Leave Type', border: OutlineInputBorder()),
                  items: ['Casual', 'Sick', 'Annual', 'Unpaid', 'Other']
                      .map((t) => DropdownMenuItem(value: t, child: Text(t)))
                      .toList(),
                  onChanged: (v) => setS(() => leaveType = v ?? 'Casual'),
                ),
                const SizedBox(height: 8),
                TextField(controller: startCtrl, decoration: const InputDecoration(labelText: 'Start Date (YYYY-MM-DD)', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: endCtrl, decoration: const InputDecoration(labelText: 'End Date (YYYY-MM-DD)', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: reasonCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Reason', border: OutlineInputBorder())),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                try {
                  await TaskMsApi.action('request_leave', {
                    'unit_id': unitId,
                    'leave_type': leaveType,
                    'start_date': startCtrl.text.trim(),
                    'end_date': endCtrl.text.trim(),
                    'reason': reasonCtrl.text.trim(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _toast('Leave request submitted');
                  await _load();
                } catch (e) {
                  _toast(e.toString().replaceFirst('Exception: ', ''));
                }
              },
              child: const Text('Submit'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final canManage = TaskMsApi.role == 'admin' || TaskMsApi.role == 'manager';

    return Scaffold(
      appBar: AppBar(
        title: const Text('Attendance & Leave', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
        bottom: TabBar(
          controller: _tabs,
          tabs: const [
            Tab(icon: Icon(Icons.fingerprint), text: 'Attendance'),
            Tab(icon: Icon(Icons.event_busy_outlined), text: 'Leave Requests'),
          ],
        ),
      ),
      floatingActionButton: _tabs.index == 1
          ? FloatingActionButton.extended(
              onPressed: _requestLeave,
              icon: const Icon(Icons.add),
              label: const Text('Request Leave'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : TabBarView(
              controller: _tabs,
              children: [
                RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.all(14),
                    children: [
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(16),
                          child: Row(
                            children: [
                              Expanded(
                                child: FilledButton.icon(
                                  onPressed: _busy ? null : () => _clock('clock_in'),
                                  icon: const Icon(Icons.login),
                                  label: const Text('Check In'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: OutlinedButton.icon(
                                  onPressed: _busy ? null : () => _clock('clock_out'),
                                  icon: const Icon(Icons.logout),
                                  label: const Text('Check Out'),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 10),
                      ..._records.map((r) => Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              leading: const Icon(Icons.access_time, color: Color(0xFF2563EB)),
                              title: Text('${r['work_date'] ?? ''} · ${r['status'] ?? 'Present'}', style: const TextStyle(fontWeight: FontWeight.w700)),
                              subtitle: Text('Worked: ${r['worked_minutes'] ?? 0} min · IP: ${r['check_in_ip'] ?? '—'}'),
                            ),
                          )),
                      if (_records.isEmpty) const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('No attendance records yet'))),
                    ],
                  ),
                ),
                RefreshIndicator(
                  onRefresh: _load,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(14, 14, 14, 90),
                    children: [
                      ..._leaves.map((lv) {
                        final pending = lv['status'] == 'Pending';
                        return Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            title: Text('${lv['leave_type'] ?? 'Leave'} · ${lv['status']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text('${lv['start_date']} → ${lv['end_date']}\n${lv['reason'] ?? ''}'),
                            isThreeLine: true,
                            trailing: canManage && pending
                                ? Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      IconButton(
                                        icon: const Icon(Icons.check_circle, color: Colors.green),
                                        onPressed: () async {
                                          try {
                                            await TaskMsApi.action('decide_leave', {'leave_id': lv['id'], 'decision': 'Approved'});
                                            await _load();
                                          } catch (e) {
                                            _toast(e.toString().replaceFirst('Exception: ', ''));
                                          }
                                        },
                                      ),
                                      IconButton(
                                        icon: const Icon(Icons.cancel, color: Colors.red),
                                        onPressed: () async {
                                          try {
                                            await TaskMsApi.action('decide_leave', {'leave_id': lv['id'], 'decision': 'Rejected'});
                                            await _load();
                                          } catch (e) {
                                            _toast(e.toString().replaceFirst('Exception: ', ''));
                                          }
                                        },
                                      ),
                                    ],
                                  )
                                : null,
                          ),
                        );
                      }),
                      if (_leaves.isEmpty) const Center(child: Padding(padding: EdgeInsets.all(24), child: Text('No leave requests yet'))),
                    ],
                  ),
                ),
              ],
            ),
    );
  }
}
