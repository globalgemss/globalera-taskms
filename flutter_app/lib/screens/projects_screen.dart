import 'package:flutter/material.dart';
import '../services/api.dart';

class ProjectsScreen extends StatefulWidget {
  const ProjectsScreen({super.key});

  @override
  State<ProjectsScreen> createState() => _ProjectsScreenState();
}

class _ProjectsScreenState extends State<ProjectsScreen> {
  bool _loading = true;
  String? _selectedUnitId;
  List<Map<String, dynamic>> _units = [];
  List<Map<String, dynamic>> _projects = [];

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
        TaskMsApi.query('business_units', limit: 100),
        TaskMsApi.query('projects', limit: 200),
      ]);
      if (mounted) {
        setState(() {
          _units = res[0];
          _projects = res[1];
        });
      }
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createWorkspace() async {
    final nameCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Workspace'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(controller: nameCtrl, autofocus: true, decoration: const InputDecoration(labelText: 'Workspace Name', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: codeCtrl, decoration: const InputDecoration(labelText: 'Code (e.g. SALES)', border: OutlineInputBorder())),
              const SizedBox(height: 8),
              TextField(controller: descCtrl, decoration: const InputDecoration(labelText: 'Description (Optional)', border: OutlineInputBorder())),
            ],
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final name = nameCtrl.text.trim();
              final code = codeCtrl.text.trim().isEmpty
                  ? name.toUpperCase().replaceAll(RegExp(r'[^A-Z0-9]'), '_')
                  : codeCtrl.text.trim().toUpperCase();
              if (name.length < 2) {
                _toast('Enter workspace name');
                return;
              }
              try {
                await TaskMsApi.action('create_unit', {
                  'name': name,
                  'code': code,
                  'description': descCtrl.text.trim(),
                  'color': '#2563eb',
                });
                if (ctx.mounted) Navigator.pop(ctx);
                _toast('Workspace "$name" created');
                await _load();
              } catch (e) {
                _toast(e.toString().replaceFirst('Exception: ', ''));
              }
            },
            child: const Text('Create'),
          ),
        ],
      ),
    );
  }

  Future<void> _createProject() async {
    if (_units.isEmpty) {
      _toast('Create a Workspace first.');
      return;
    }
    String unitId = _selectedUnitId ?? _units.first['id'].toString();
    final nameCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('New Project'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: unitId,
                  decoration: const InputDecoration(labelText: 'Workspace', border: OutlineInputBorder()),
                  items: _units
                      .map((u) => DropdownMenuItem(value: u['id'].toString(), child: Text('${u['name']}')))
                      .toList(),
                  onChanged: (v) => setS(() => unitId = v ?? unitId),
                ),
                const SizedBox(height: 8),
                TextField(controller: nameCtrl, autofocus: true, decoration: const InputDecoration(labelText: 'Project Name', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: descCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Description', border: OutlineInputBorder())),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                final name = nameCtrl.text.trim();
                if (name.length < 3) {
                  _toast('Project name must be at least 3 chars');
                  return;
                }
                try {
                  await TaskMsApi.action('create_project', {
                    'unit_id': unitId,
                    'name': name,
                    'description': descCtrl.text.trim(),
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _toast('Project "$name" created');
                  await _load();
                } catch (e) {
                  _toast(e.toString().replaceFirst('Exception: ', ''));
                }
              },
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _openProjectMilestones(Map<String, dynamic> proj) async {
    final pid = proj['id'].toString();
    final titleCtrl = TextEditingController();
    List<Map<String, dynamic>> ms = [];
    try {
      ms = await TaskMsApi.query(
        'project_milestones',
        filters: [
          {'col': 'project_id', 'op': 'eq', 'val': pid}
        ],
        limit: 100,
      );
    } catch (_) {}

    if (!mounted) return;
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
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${proj['name']}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
                Text('${proj['project_no'] ?? ''} · ${proj['status'] ?? 'Active'}', style: const TextStyle(color: Colors.grey, fontSize: 12)),
                if ((proj['description'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text('${proj['description']}'),
                ],
                const SizedBox(height: 14),
                const Text('Milestones', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                if (ms.isEmpty) const Text('No milestones yet.', style: TextStyle(color: Colors.grey, fontSize: 12.5)),
                ...ms.map((m) {
                  final done = m['is_done'] == 1 || m['is_done'] == true;
                  return CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: done,
                    title: Text('${m['title']}', style: TextStyle(decoration: done ? TextDecoration.lineThrough : null)),
                    onChanged: (v) async {
                      try {
                        await TaskMsApi.action('complete_milestone', {'milestone_id': m['id'], 'is_done': v ?? false});
                        setS(() => m['is_done'] = (v ?? false) ? 1 : 0);
                      } catch (e) {
                        _toast(e.toString().replaceFirst('Exception: ', ''));
                      }
                    },
                  );
                }),
                if (TaskMsApi.role == 'admin' || TaskMsApi.role == 'manager') ...[
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: titleCtrl,
                          decoration: const InputDecoration(hintText: 'Add milestone...', isDense: true, border: OutlineInputBorder()),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        onPressed: () async {
                          final t = titleCtrl.text.trim();
                          if (t.isEmpty) return;
                          try {
                            final r = await TaskMsApi.action('create_milestone', {'project_id': pid, 'title': t});
                            setS(() {
                              ms.add({'id': r['id'], 'title': t, 'is_done': 0});
                              titleCtrl.clear();
                            });
                          } catch (e) {
                            _toast(e.toString().replaceFirst('Exception: ', ''));
                          }
                        },
                        child: const Text('Add'),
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
    final canManage = isAdmin || TaskMsApi.role == 'manager';
    final visible = _projects.where((p) {
      if (_selectedUnitId == null) return true;
      return p['unit_id'] == _selectedUnitId;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Workspaces & Projects', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          if (isAdmin)
            IconButton(
              tooltip: 'New Workspace',
              icon: const Icon(Icons.add_business_outlined),
              onPressed: _createWorkspace,
            ),
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
      ),
      floatingActionButton: canManage
          ? FloatingActionButton.extended(
              onPressed: _createProject,
              icon: const Icon(Icons.add),
              label: const Text('New Project'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_units.isNotEmpty)
                  SizedBox(
                    height: 50,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
                            label: Text('All (${_units.length})'),
                            selected: _selectedUnitId == null,
                            onSelected: (_) => setState(() => _selectedUnitId = null),
                          ),
                        ),
                        ..._units.map(
                          (u) => Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ChoiceChip(
                              label: Text((u['name'] ?? 'Workspace').toString()),
                              selected: _selectedUnitId == u['id'],
                              onSelected: (_) => setState(() => _selectedUnitId = u['id'].toString()),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                Expanded(
                  child: visible.isEmpty
                      ? const Center(child: Text('No projects in this workspace.'))
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: ListView.builder(
                            padding: const EdgeInsets.fromLTRB(12, 8, 12, 90),
                            itemCount: visible.length,
                            itemBuilder: (_, i) {
                              final p = visible[i];
                              return Card(
                                margin: const EdgeInsets.only(bottom: 10),
                                child: ListTile(
                                  leading: const CircleAvatar(
                                    backgroundColor: Color(0xFFEEF2FF),
                                    child: Icon(Icons.work_outline, color: Color(0xFF4338CA)),
                                  ),
                                  title: Text(
                                    (p['name'] ?? 'Project').toString(),
                                    style: const TextStyle(fontWeight: FontWeight.w700),
                                  ),
                                  subtitle: Text('${p['project_no'] ?? ''} · ${p['status'] ?? 'Active'}'),
                                  trailing: const Icon(Icons.chevron_right),
                                  onTap: () => _openProjectMilestones(p),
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
