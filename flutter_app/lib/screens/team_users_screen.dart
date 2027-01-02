import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api.dart';

class TeamUsersScreen extends StatefulWidget {
  const TeamUsersScreen({super.key});

  @override
  State<TeamUsersScreen> createState() => _TeamUsersScreenState();
}

class _TeamUsersScreenState extends State<TeamUsersScreen> {
  bool _loading = true;
  String _search = '';
  String _roleFilter = 'all';
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _units = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await Future.wait([
        TaskMsApi.query('profiles', limit: 200),
        TaskMsApi.query('business_units', limit: 50),
      ]);
      if (mounted) {
        setState(() {
          _users = res[0];
          _units = res[1];
        });
      }
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createUser() async {
    if (_units.isEmpty) {
      _toast('Create a Workspace first.');
      return;
    }
    final nameCtrl = TextEditingController();
    final phoneCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final desigCtrl = TextEditingController();
    final startCtrl = TextEditingController(text: '10:00');
    final endCtrl = TextEditingController(text: '17:00');
    String role = 'staff';
    String unitId = _units.first['id'].toString();

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Add Team Member'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: nameCtrl, autofocus: true, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'staff', child: Text('Staff')),
                    DropdownMenuItem(value: 'manager', child: Text('Manager')),
                    DropdownMenuItem(value: 'admin', child: Text('Admin')),
                  ],
                  onChanged: (v) => setS(() => role = v ?? 'staff'),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: unitId,
                  decoration: const InputDecoration(labelText: 'Primary Workspace', border: OutlineInputBorder()),
                  items: _units.map((u) => DropdownMenuItem(value: u['id'].toString(), child: Text('${u['name']}'))).toList(),
                  onChanged: (v) => setS(() => unitId = v ?? unitId),
                ),
                const SizedBox(height: 8),
                TextField(controller: phoneCtrl, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone Number (for OTP Login)', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: emailCtrl, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email (Required for Admin/Manager)', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: desigCtrl, decoration: const InputDecoration(labelText: 'Designation', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: TextField(controller: startCtrl, decoration: const InputDecoration(labelText: 'Duty Start (HH:MM)', border: OutlineInputBorder()))),
                    const SizedBox(width: 8),
                    Expanded(child: TextField(controller: endCtrl, decoration: const InputDecoration(labelText: 'Duty End (HH:MM)', border: OutlineInputBorder()))),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                final name = nameCtrl.text.trim();
                if (name.length < 2) {
                  _toast('Enter valid full name');
                  return;
                }
                try {
                  final res = await TaskMsApi.action('create_user', {
                    'full_name': name,
                    'role': role,
                    'unit_id': unitId,
                    'phone': phoneCtrl.text.trim(),
                    'email': emailCtrl.text.trim(),
                    'designation': desigCtrl.text.trim(),
                    'duty_start_time': startCtrl.text.trim(),
                    'duty_end_time': endCtrl.text.trim(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  await _load();
                  final pass = res['temporary_password']?.toString();
                  if (pass != null && mounted) {
                    showDialog(
                      context: context,
                      builder: (d) => AlertDialog(
                        title: Text('$name Added!'),
                        content: SelectableText('Email: ${emailCtrl.text.trim()}\nTemp Password: $pass'),
                        actions: [
                          TextButton(
                            onPressed: () {
                              Clipboard.setData(ClipboardData(text: pass));
                              _toast('Password copied');
                            },
                            child: const Text('Copy'),
                          ),
                          FilledButton(onPressed: () => Navigator.pop(d), child: const Text('OK')),
                        ],
                      ),
                    );
                  } else {
                    _toast('$name added');
                  }
                } catch (e) {
                  _toast(e.toString().replaceFirst('Exception: ', ''));
                }
              },
              child: const Text('Add Member'),
            ),
          ],
        ),
      ),
    );
  }

  void _openPersonSheet(Map<String, dynamic> u) {
    final isAdmin = TaskMsApi.role == 'admin';
    final active = u['status'] == 'Active';
    final startCtrl = TextEditingController(text: '${u['duty_start_time'] ?? '10:00'}');
    final endCtrl = TextEditingController(text: '${u['duty_end_time'] ?? '17:00'}');
    final phoneCtrl = TextEditingController(text: '${u['phone'] ?? ''}');
    String role = '${u['role'] ?? 'staff'}';

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(ctx).viewInsets.bottom + 18),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    CircleAvatar(
                      radius: 26,
                      backgroundColor: Theme.of(context).colorScheme.primary,
                      child: Text(
                        '${u['full_name'] ?? 'U'}'.isNotEmpty ? '${u['full_name']}'[0].toUpperCase() : 'U',
                        style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${u['full_name'] ?? ''}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                          Text('${u['user_code'] ?? ''} · ${'${u['role']}'.toUpperCase()} · ${u['status']}', style: const TextStyle(fontSize: 12, color: Colors.grey)),
                          if ((u['designation'] ?? '').toString().isNotEmpty)
                            Text('${u['designation']}', style: TextStyle(fontSize: 12, color: Theme.of(context).colorScheme.primary)),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                TextField(controller: phoneCtrl, enabled: isAdmin, decoration: const InputDecoration(labelText: 'Phone', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                if (isAdmin) ...[
                  DropdownButtonFormField<String>(
                    initialValue: ['admin', 'manager', 'staff'].contains(role) ? role : 'staff',
                    decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder()),
                    items: const [
                      DropdownMenuItem(value: 'staff', child: Text('Staff')),
                      DropdownMenuItem(value: 'manager', child: Text('Manager')),
                      DropdownMenuItem(value: 'admin', child: Text('Admin')),
                    ],
                    onChanged: (v) => setS(() => role = v ?? 'staff'),
                  ),
                  const SizedBox(height: 8),
                ],
                Row(
                  children: [
                    Expanded(child: TextField(controller: startCtrl, enabled: isAdmin, decoration: const InputDecoration(labelText: 'Duty Start', border: OutlineInputBorder()))),
                    const SizedBox(width: 8),
                    Expanded(child: TextField(controller: endCtrl, enabled: isAdmin, decoration: const InputDecoration(labelText: 'Duty End', border: OutlineInputBorder()))),
                  ],
                ),
                if (isAdmin) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton(
                          style: OutlinedButton.styleFrom(foregroundColor: active ? Colors.red : Colors.green),
                          onPressed: () async {
                            try {
                              await TaskMsApi.action('update_user', {
                                'user_id': u['id'],
                                'status': active ? 'Inactive' : 'Active',
                              });
                              if (ctx.mounted) Navigator.pop(ctx);
                              await _load();
                              _toast(active ? 'User deactivated' : 'User activated');
                            } catch (e) {
                              _toast(e.toString().replaceFirst('Exception: ', ''));
                            }
                          },
                          child: Text(active ? 'Deactivate' : 'Activate'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: FilledButton(
                          onPressed: () async {
                            try {
                              await TaskMsApi.action('update_user', {
                                'user_id': u['id'],
                                'phone': phoneCtrl.text.trim(),
                                'role': role,
                                'duty_start_time': startCtrl.text.trim(),
                                'duty_end_time': endCtrl.text.trim(),
                              });
                              if (ctx.mounted) Navigator.pop(ctx);
                              await _load();
                              _toast('Profile updated');
                            } catch (e) {
                              _toast(e.toString().replaceFirst('Exception: ', ''));
                            }
                          },
                          child: const Text('Save Changes'),
                        ),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    final filtered = _users.where((u) {
      if (_roleFilter != 'all' && u['role'] != _roleFilter) return false;
      if (_search.trim().isEmpty) return true;
      final q = _search.trim().toLowerCase();
      return '${u['full_name']} ${u['phone'] ?? ''} ${u['email'] ?? ''} ${u['designation'] ?? ''}'.toLowerCase().contains(q);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: Text('Team & Users (${_users.length})', style: const TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              onPressed: _createUser,
              icon: const Icon(Icons.person_add),
              label: const Text('Add Member'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
                  child: TextField(
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      hintText: 'Search team member...',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (v) => setState(() => _search = v),
                  ),
                ),
                SizedBox(
                  height: 44,
                  child: ListView(
                    scrollDirection: Axis.horizontal,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
                    children: ['all', 'admin', 'manager', 'staff'].map((r) {
                      return Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: ChoiceChip(
                          label: Text(r == 'all' ? 'All' : r.toUpperCase()),
                          selected: _roleFilter == r,
                          onSelected: (_) => setState(() => _roleFilter = r),
                        ),
                      );
                    }).toList(),
                  ),
                ),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _load,
                    child: ListView.builder(
                      padding: const EdgeInsets.fromLTRB(12, 6, 12, 90),
                      itemCount: filtered.length,
                      itemBuilder: (_, i) {
                        final u = filtered[i];
                        final active = u['status'] == 'Active';
                        return Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            leading: CircleAvatar(
                              backgroundColor: active ? Theme.of(context).colorScheme.primaryContainer : Colors.grey.shade300,
                              child: Text(
                                '${u['full_name'] ?? 'U'}'.isNotEmpty ? '${u['full_name']}'[0].toUpperCase() : 'U',
                                style: const TextStyle(fontWeight: FontWeight.w800),
                              ),
                            ),
                            title: Text('${u['full_name'] ?? ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                            subtitle: Text(
                              '${'${u['role']}'.toUpperCase()} · ${u['phone'] ?? u['email'] ?? ''}\nDuty: ${u['duty_start_time'] ?? '10:00'}–${u['duty_end_time'] ?? '17:00'}',
                              style: const TextStyle(fontSize: 12),
                            ),
                            isThreeLine: true,
                            trailing: Icon(
                              active ? Icons.check_circle : Icons.pause_circle,
                              color: active ? Colors.green : Colors.red,
                              size: 20,
                            ),
                            onTap: () => _openPersonSheet(u),
                          ),
                        );
                      },
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
