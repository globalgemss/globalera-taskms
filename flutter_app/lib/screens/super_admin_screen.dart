import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api.dart';

const List<Map<String, String>> kOrgFeatureMeta = [
  {'key': 'tasks_projects', 'label': 'Workspaces, Projects & Tasks', 'group': 'Core Work'},
  {'key': 'self_tasks', 'label': 'Staff Self Tasks', 'group': 'Core Work'},
  {'key': 'time_tracking', 'label': 'Live Timer & Duty Hours', 'group': 'Core Work'},
  {'key': 'calendar_planning', 'label': 'Calendar & Work Planning', 'group': 'Core Work'},
  {'key': 'attendance_gps', 'label': 'Attendance & Leave', 'group': 'HR & Finance'},
  {'key': 'location_geofence', 'label': 'GPS Geofence / Location Service', 'group': 'HR & Finance'},
  {'key': 'biometric_sync', 'label': 'Biometric Device Sync', 'group': 'HR & Finance'},
  {'key': 'payroll_rent', 'label': 'Payroll, Payslips & Rent', 'group': 'HR & Finance'},
  {'key': 'reports_analytics', 'label': 'Reports & Analytics', 'group': 'HR & Finance'},
  {'key': 'team_chat', 'label': 'Team Chat / DM', 'group': 'Communication & Files'},
  {'key': 'document_drive', 'label': 'Document Drive & My Drive', 'group': 'Communication & Files'},
  {'key': 'notes_voice', 'label': 'Notes, Sticky & Voice', 'group': 'Communication & Files'},
  {'key': 'notices_board', 'label': 'Notices Board', 'group': 'Communication & Files'},
  {'key': 'sms_notifications', 'label': 'Aakash SMS Alerts', 'group': 'Integrations'},
  {'key': 'ai_assistant', 'label': 'Gemini AI Assistant', 'group': 'Integrations'},
];

bool _hasFeature(Map<String, dynamic>? features, String key) {
  if (features == null) return true;
  if (features.containsKey(key)) return features[key] == true;
  return true;
}

class SuperAdminScreen extends StatefulWidget {
  const SuperAdminScreen({super.key});

  @override
  State<SuperAdminScreen> createState() => _SuperAdminScreenState();
}

class _SuperAdminScreenState extends State<SuperAdminScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabs;
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _orgs = [];
  List<Map<String, dynamic>> _users = [];
  Map<String, dynamic> _totals = {};
  String _userSearch = '';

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

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final stats = await TaskMsApi.action('sa_stats', {});
      final uRes = await TaskMsApi.action('sa_list_users', {});
      setState(() {
        _orgs = List<Map<String, dynamic>>.from(stats['organizations'] ?? []);
        _totals = Map<String, dynamic>.from(stats['totals'] ?? {});
        _users = List<Map<String, dynamic>>.from(uRes['users'] ?? []);
        _loading = false;
      });
    } catch (e) {
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  void _showCredDialog(String title, String email, String pass) {
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(title),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Email:', style: TextStyle(fontSize: 12, color: Colors.grey)),
            SelectableText(email, style: const TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            const Text('Temporary Password:', style: TextStyle(fontSize: 12, color: Colors.grey)),
            SelectableText(pass, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: 'Email: $email\nPassword: $pass'));
              ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Copied credentials')));
            },
            child: const Text('Copy'),
          ),
          FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Done')),
        ],
      ),
    );
  }

  void _openEditQuotas(Map<String, dynamic> org) {
    final ws = TextEditingController(text: '${org['max_workspaces'] ?? 2}');
    final prj = TextEditingController(text: '${org['max_projects'] ?? 5}');
    final usr = TextEditingController(text: '${org['max_users'] ?? 5}');
    final sto = TextEditingController(text: '${org['max_storage_mb'] ?? 100}');
    final fsz = TextEditingController(text: '${org['max_file_size_mb'] ?? 10}');
    final sms = TextEditingController(text: '${org['sms_monthly_limit'] ?? 50}');
    final ai = TextEditingController(text: '${org['ai_monthly_limit'] ?? 50}');
    final bio = TextEditingController(text: '${org['max_biometric_devices'] ?? 1}');
    final loc = TextEditingController(text: '${org['max_office_locations'] ?? 1}');
    String plan = '${org['plan'] ?? 'Trial'}';
    bool smsOn = org['sms_enabled'] == true || org['sms_enabled'] == 1;
    bool aiOn = org['ai_enabled'] == true || org['ai_enabled'] == 1;

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(ctx).viewInsets.bottom + 16),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text('Quotas — ${org['name']}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: ['Trial', 'Basic', 'Pro', 'Enterprise'].contains(plan) ? plan : 'Trial',
                  decoration: const InputDecoration(labelText: 'Plan', border: OutlineInputBorder()),
                  items: ['Trial', 'Basic', 'Pro', 'Enterprise']
                      .map((p) => DropdownMenuItem(value: p, child: Text(p)))
                      .toList(),
                  onChanged: (v) => setS(() => plan = v ?? 'Trial'),
                ),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: TextField(controller: ws, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max Workspaces', border: OutlineInputBorder()))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: prj, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max Projects', border: OutlineInputBorder()))),
                ]),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: TextField(controller: usr, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max Users', border: OutlineInputBorder()))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: sto, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Storage (MB)', border: OutlineInputBorder()))),
                ]),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: TextField(controller: fsz, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Max File (MB)', border: OutlineInputBorder()))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: sms, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'SMS / mo', border: OutlineInputBorder()))),
                ]),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: TextField(controller: ai, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'AI / mo', border: OutlineInputBorder()))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: bio, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Biometric Dev', border: OutlineInputBorder()))),
                  const SizedBox(width: 8),
                  Expanded(child: TextField(controller: loc, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'GPS Locations', border: OutlineInputBorder()))),
                ]),
                SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('SMS Enabled'), value: smsOn, onChanged: (v) => setS(() => smsOn = v)),
                SwitchListTile(contentPadding: EdgeInsets.zero, title: const Text('Gemini AI Enabled'), value: aiOn, onChanged: (v) => setS(() => aiOn = v)),
                const SizedBox(height: 8),
                FilledButton(
                  onPressed: () async {
                    try {
                      await TaskMsApi.action('sa_update_org', {
                        'org_id': org['id'],
                        'plan': plan,
                        'max_workspaces': int.tryParse(ws.text) ?? 2,
                        'max_projects': int.tryParse(prj.text) ?? 5,
                        'max_users': int.tryParse(usr.text) ?? 5,
                        'max_storage_mb': int.tryParse(sto.text) ?? 100,
                        'max_file_size_mb': int.tryParse(fsz.text) ?? 10,
                        'sms_monthly_limit': int.tryParse(sms.text) ?? 50,
                        'ai_monthly_limit': int.tryParse(ai.text) ?? 50,
                        'max_biometric_devices': int.tryParse(bio.text) ?? 1,
                        'max_office_locations': int.tryParse(loc.text) ?? 1,
                        'sms_enabled': smsOn,
                        'ai_enabled': aiOn,
                      });
                      if (ctx.mounted) Navigator.pop(ctx);
                      await _load();
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Quotas updated')));
                      }
                    } catch (e) {
                      if (mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                      }
                    }
                  },
                  child: const Text('Save Quotas'),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  void _openEditModules(Map<String, dynamic> org) {
    final existing = org['features'] is Map ? Map<String, dynamic>.from(org['features']) : <String, dynamic>{};
    final draft = <String, bool>{
      for (final f in kOrgFeatureMeta) f['key']!: _hasFeature(existing, f['key']!),
    };
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.78,
          builder: (_, ctrl) => Column(
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                child: Text('15 Module Toggles — ${org['name']}', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              ),
              Expanded(
                child: ListView(
                  controller: ctrl,
                  children: kOrgFeatureMeta.map((f) {
                    final k = f['key']!;
                    return SwitchListTile(
                      title: Text(f['label']!, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600)),
                      subtitle: Text('${f['group']} · $k', style: const TextStyle(fontSize: 11.5)),
                      value: draft[k] ?? true,
                      onChanged: (v) => setS(() => draft[k] = v),
                    );
                  }).toList(),
                ),
              ),
              Padding(
                padding: const EdgeInsets.all(14),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: () async {
                      try {
                        await TaskMsApi.action('sa_update_org', {'org_id': org['id'], 'features': draft});
                        if (ctx.mounted) Navigator.pop(ctx);
                        await _load();
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Modules updated')));
                        }
                      } catch (e) {
                        if (mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                        }
                      }
                    },
                    child: const Text('Save Modules'),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _openCreateOrg() {
    final name = TextEditingController();
    final code = TextEditingController();
    final adminName = TextEditingController();
    final adminEmail = TextEditingController();
    final adminPhone = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Company (Starter Plan)'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Default: 2 Workspaces · 5 Projects · 5 Users · 100 MB · 50 SMS · 50 AI · 1 Bio · 1 GPS',
                style: TextStyle(fontSize: 11.5, color: Colors.grey),
              ),
              const SizedBox(height: 10),
              TextField(controller: name, decoration: const InputDecoration(labelText: 'Company Name', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: code, decoration: const InputDecoration(labelText: 'Company Code', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: adminName, decoration: const InputDecoration(labelText: 'Admin Full Name', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: adminEmail, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Admin Email', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: adminPhone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Admin Phone (OTP)', border: OutlineInputBorder())),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              try {
                final res = await TaskMsApi.action('sa_create_org', {
                  'name': name.text.trim(),
                  'code': code.text.trim().toUpperCase(),
                  'plan': 'Trial',
                  'max_workspaces': 2,
                  'max_projects': 5,
                  'max_users': 5,
                  'max_storage_mb': 100,
                  'max_file_size_mb': 10,
                  'sms_monthly_limit': 50,
                  'ai_monthly_limit': 50,
                  'max_biometric_devices': 1,
                  'max_office_locations': 1,
                  'admin_name': adminName.text.trim(),
                  'admin_email': adminEmail.text.trim(),
                  'admin_phone': adminPhone.text.trim(),
                });
                if (ctx.mounted) Navigator.pop(ctx);
                await _load();
                final adm = res['admin'] as Map<String, dynamic>?;
                if (adm != null && mounted) {
                  _showCredDialog('Company Created', '${adm['email']}', '${adm['temporary_password']}');
                }
              } catch (e) {
                if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
              }
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
  }

  void _openCreateUser() {
    if (_orgs.isEmpty) return;
    String orgId = '${_orgs.first['id']}';
    String role = 'staff';
    final name = TextEditingController();
    final phone = TextEditingController();
    final email = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Create Global User'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: orgId,
                  decoration: const InputDecoration(labelText: 'Organization', border: OutlineInputBorder()),
                  items: _orgs.map((o) => DropdownMenuItem(value: '${o['id']}', child: Text('${o['name']}'))).toList(),
                  onChanged: (v) => setS(() => orgId = v ?? orgId),
                ),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: role,
                  decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder()),
                  items: const [
                    DropdownMenuItem(value: 'admin', child: Text('Org Admin')),
                    DropdownMenuItem(value: 'manager', child: Text('Manager')),
                    DropdownMenuItem(value: 'staff', child: Text('Staff')),
                  ],
                  onChanged: (v) => setS(() => role = v ?? 'staff'),
                ),
                const SizedBox(height: 8),
                TextField(controller: name, decoration: const InputDecoration(labelText: 'Full Name', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: phone, keyboardType: TextInputType.phone, decoration: const InputDecoration(labelText: 'Phone (OTP Login)', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email (Optional)', border: OutlineInputBorder())),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                try {
                  final res = await TaskMsApi.action('sa_create_user', {
                    'org_id': orgId,
                    'role': role,
                    'full_name': name.text.trim(),
                    'phone': phone.text.trim(),
                    'email': email.text.trim(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  await _load();
                  final u = res['user'] as Map<String, dynamic>?;
                  if (u != null && mounted) {
                    _showCredDialog('User Created', '${u['email']}', '${res['temporary_password']}');
                  }
                } catch (e) {
                  if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('$e')));
                }
              },
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final filteredUsers = _users.where((u) {
      if (_userSearch.trim().isEmpty) return true;
      final q = _userSearch.trim().toLowerCase();
      return '${u['full_name']} ${u['phone'] ?? ''} ${u['email']} ${u['org_name'] ?? ''} ${u['role']}'.toLowerCase().contains(q);
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Super Admin Console', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
        bottom: TabBar(
          controller: _tabs,
          tabs: [
            Tab(icon: const Icon(Icons.business), text: 'Companies (${_orgs.length})'),
            Tab(icon: const Icon(Icons.group), text: 'Users (${_users.length})'),
          ],
        ),
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _tabs.index == 0 ? _openCreateOrg() : _openCreateUser(),
        icon: Icon(_tabs.index == 0 ? Icons.add_business : Icons.person_add),
        label: Text(_tabs.index == 0 ? 'New Company' : 'New User'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Padding(padding: const EdgeInsets.all(20), child: Text(_error!, textAlign: TextAlign.center)))
              : TabBarView(
                  controller: _tabs,
                  children: [
                    // TAB 1: COMPANIES & QUOTAS
                    RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(14, 12, 14, 88),
                        children: [
                          Row(
                            children: [
                              _miniStat('Companies', '${_totals['companies'] ?? 0}'),
                              const SizedBox(width: 8),
                              _miniStat('Active', '${_totals['active'] ?? 0}'),
                              const SizedBox(width: 8),
                              _miniStat('Users', '${_totals['users'] ?? 0}'),
                              const SizedBox(width: 8),
                              _miniStat('Tasks', '${_totals['tasks'] ?? 0}'),
                            ],
                          ),
                          const SizedBox(height: 12),
                          ..._orgs.map((o) {
                            final features = o['features'] is Map ? Map<String, dynamic>.from(o['features']) : null;
                            final onCount = kOrgFeatureMeta.where((f) => _hasFeature(features, f['key']!)).length;
                            final active = o['status'] == 'Active';
                            return Card(
                              margin: const EdgeInsets.only(bottom: 10),
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment: CrossAxisAlignment.start,
                                            children: [
                                              Text('${o['name']}', style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800)),
                                              Text('${o['code']} · ${o['plan']} · $onCount/15 modules', style: const TextStyle(fontSize: 12, color: Color(0xFF64748B))),
                                            ],
                                          ),
                                        ),
                                        Chip(
                                          label: Text('${o['status']}', style: TextStyle(fontSize: 11, color: active ? Colors.green.shade800 : Colors.red.shade800)),
                                          backgroundColor: active ? Colors.green.shade50 : Colors.red.shade50,
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 8),
                                    Wrap(
                                      spacing: 6,
                                      runSpacing: 6,
                                      children: [
                                        _quotaPill('WS', '${o['workspace_count']}/${o['max_workspaces'] ?? 2}'),
                                        _quotaPill('PRJ', '${o['project_count']}/${o['max_projects'] ?? 5}'),
                                        _quotaPill('USR', '${o['user_count']}/${o['max_users'] ?? 5}'),
                                        _quotaPill('Drive', '${o['storage_used_mb']}/${o['max_storage_mb'] ?? 100} MB'),
                                        _quotaPill('SMS', '${o['sms_used_month']}/${o['sms_monthly_limit'] ?? 50}'),
                                        _quotaPill('AI', '${o['ai_used_month']}/${o['ai_monthly_limit'] ?? 50}'),
                                        _quotaPill('Bio', '${o['biometric_count']}/${o['max_biometric_devices'] ?? 1}'),
                                        _quotaPill('GPS', '${o['location_count']}/${o['max_office_locations'] ?? 1}'),
                                      ],
                                    ),
                                    const SizedBox(height: 10),
                                    Row(
                                      children: [
                                        Expanded(child: OutlinedButton.icon(onPressed: () => _openEditQuotas(o), icon: const Icon(Icons.tune, size: 16), label: const Text('Quotas'))),
                                        const SizedBox(width: 8),
                                        Expanded(child: OutlinedButton.icon(onPressed: () => _openEditModules(o), icon: const Icon(Icons.toggle_on, size: 16), label: const Text('Modules'))),
                                      ],
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }),
                        ],
                      ),
                    ),
                    // TAB 2: GLOBAL USERS
                    RefreshIndicator(
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(14, 12, 14, 88),
                        children: [
                          TextField(
                            decoration: const InputDecoration(prefixIcon: Icon(Icons.search), hintText: 'Search name, phone, org...', border: OutlineInputBorder()),
                            onChanged: (v) => setState(() => _userSearch = v),
                          ),
                          const SizedBox(height: 10),
                          ...filteredUsers.map((u) {
                            final isSA = u['is_super_admin'] == true;
                            final active = u['status'] == 'Active';
                            return Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                title: Text('${u['full_name']} ${isSA ? '★' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
                                subtitle: Text('${u['org_name'] ?? ''} · ${u['phone'] ?? u['email']} · ${'${u['role']}'.toUpperCase()} · PIN: ${u['has_pin'] == true ? 'Set' : 'No'}'),
                                trailing: isSA
                                    ? const Chip(label: Text('SUPER', style: TextStyle(fontSize: 10)))
                                    : PopupMenuButton<String>(
                                        onSelected: (act) async {
                                          final messenger = ScaffoldMessenger.of(context);
                                          try {
                                            if (act == 'reset_pin') {
                                              await TaskMsApi.action('sa_update_user', {'user_id': u['id'], 'reset_pin': true});
                                            } else if (act == 'toggle_status') {
                                              await TaskMsApi.action('sa_update_user', {'user_id': u['id'], 'status': active ? 'Inactive' : 'Active'});
                                            } else if (act == 'reset_pass') {
                                              final r = await TaskMsApi.action('sa_update_user', {'user_id': u['id'], 'reset_password': true});
                                              if (r['temporary_password'] != null && mounted) {
                                                _showCredDialog('Password Reset', '${u['email']}', '${r['temporary_password']}');
                                              }
                                            }
                                            await _load();
                                          } catch (e) {
                                            messenger.showSnackBar(SnackBar(content: Text('$e')));
                                          }
                                        },
                                        itemBuilder: (_) => [
                                          if (u['has_pin'] == true) const PopupMenuItem(value: 'reset_pin', child: Text('Reset 6-Digit PIN')),
                                          const PopupMenuItem(value: 'reset_pass', child: Text('Reset Password')),
                                          PopupMenuItem(value: 'toggle_status', child: Text(active ? 'Disable User' : 'Enable User')),
                                        ],
                                      ),
                              ),
                            );
                          }),
                        ],
                      ),
                    ),
                  ],
                ),
    );
  }

  Widget _miniStat(String label, String val) => Expanded(
        child: Container(
          padding: const EdgeInsets.symmetric(vertical: 10),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.surfaceContainerHighest.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Column(
            children: [
              Text(val, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
              Text(label, style: const TextStyle(fontSize: 10.5, color: Color(0xFF64748B))),
            ],
          ),
        ),
      );

  Widget _quotaPill(String k, String v) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
        decoration: BoxDecoration(
          color: Theme.of(context).colorScheme.primaryContainer.withValues(alpha: 0.55),
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text('$k: $v', style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700)),
      );
}
