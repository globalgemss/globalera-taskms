import 'dart:async';
import 'package:flutter/material.dart';
import '../services/api.dart';

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});

  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  bool _loading = true;
  String _filter = 'All';
  String _search = '';
  List<Map<String, dynamic>> _tasks = [];
  List<Map<String, dynamic>> _units = [];
  List<Map<String, dynamic>> _projects = [];
  final Map<String, Map<String, dynamic>> _timersByTask = {};
  final _quickCtrl = TextEditingController();
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _load();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && _timersByTask.values.any((t) => t['state'] == 'running')) {
        setState(() {});
      }
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    _quickCtrl.dispose();
    super.dispose();
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        TaskMsApi.query('tasks', limit: 200),
        TaskMsApi.query('business_units', limit: 50),
        TaskMsApi.query('projects', limit: 150),
        TaskMsApi.query('task_timers', limit: 200).catchError((_) => <Map<String, dynamic>>[]),
      ]);
      if (mounted) {
        setState(() {
          _tasks = results[0];
          _units = results[1];
          _projects = results[2];
          _timersByTask.clear();
          for (final tm in results[3]) {
            if (tm['user_id'] == TaskMsApi.userId || !_timersByTask.containsKey(tm['task_id'])) {
              _timersByTask['${tm['task_id']}'] = tm;
            }
          }
        });
      }
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  int _elapsedSeconds(Map<String, dynamic>? tm) {
    if (tm == null) return 0;
    int sec = (tm['elapsed_seconds'] as num?)?.toInt() ?? 0;
    if (tm['state'] == 'running' && tm['last_started_at'] != null) {
      final started = DateTime.tryParse('${tm['last_started_at']}');
      if (started != null) {
        sec += DateTime.now().toUtc().difference(started.toUtc()).inSeconds.clamp(0, 86400 * 7);
      }
    }
    return sec;
  }

  String _fmtDur(int sec) {
    final h = sec ~/ 3600;
    final m = (sec % 3600) ~/ 60;
    final s = sec % 60;
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(h)}:${two(m)}:${two(s)}';
  }

  Future<void> _timerAction(Map<String, dynamic> task, String action) async {
    String? reason;
    if (action == 'pause') {
      final ctrl = TextEditingController();
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('Pause Timer Reason'),
          content: TextField(
            controller: ctrl,
            autofocus: true,
            decoration: const InputDecoration(hintText: 'e.g. Break, meeting, shift end', border: OutlineInputBorder()),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Pause')),
          ],
        ),
      );
      if (ok != true) return;
      reason = ctrl.text.trim().isEmpty ? 'Paused on mobile' : ctrl.text.trim();
    }

    try {
      await TaskMsApi.action('timer_transition', {
        'task_id': task['id'],
        'user_id': TaskMsApi.userId,
        'timer_action': action,
        'reason': ?reason,
      });
      await _load();
      _toast('Timer ${action}d');
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _quickAdd() async {
    final title = _quickCtrl.text.trim();
    if (title.length < 3) return;
    final unitId = _units.isNotEmpty ? _units.first['id'].toString() : '';
    if (unitId.isEmpty) return;
    try {
      await TaskMsApi.action('create_task', {
        'unit_id': unitId,
        'title': title,
        'priority': 'Normal',
        'assignees': [TaskMsApi.userId],
      });
      _quickCtrl.clear();
      await _load();
      _toast('Task created!');
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _openCreateModal() async {
    if (_units.isEmpty) {
      _toast('Create a Workspace first.');
      return;
    }
    String unitId = _units.first['id'].toString();
    String? projectId;
    String priority = 'Normal';
    final titleCtrl = TextEditingController();
    final descCtrl = TextEditingController();
    final dueCtrl = TextEditingController();

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) {
          final unitProjects = _projects.where((p) => p['unit_id'] == unitId).toList();
          return AlertDialog(
            title: const Text('New Task'),
            content: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextField(controller: titleCtrl, autofocus: true, decoration: const InputDecoration(labelText: 'Task Title', border: OutlineInputBorder())),
                  const SizedBox(height: 8),
                  TextField(controller: descCtrl, maxLines: 2, decoration: const InputDecoration(labelText: 'Description', border: OutlineInputBorder())),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    initialValue: unitId,
                    decoration: const InputDecoration(labelText: 'Workspace', border: OutlineInputBorder()),
                    items: _units.map((u) => DropdownMenuItem(value: u['id'].toString(), child: Text('${u['name']}'))).toList(),
                    onChanged: (v) => setS(() {
                      unitId = v ?? unitId;
                      projectId = null;
                    }),
                  ),
                  if (unitProjects.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    DropdownButtonFormField<String?>(
                      initialValue: projectId,
                      decoration: const InputDecoration(labelText: 'Project (Optional)', border: OutlineInputBorder()),
                      items: [
                        const DropdownMenuItem(value: null, child: Text('No Project')),
                        ...unitProjects.map((p) => DropdownMenuItem(value: p['id'].toString(), child: Text('${p['name']}'))),
                      ],
                      onChanged: (v) => setS(() => projectId = v),
                    ),
                  ],
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: DropdownButtonFormField<String>(
                          initialValue: priority,
                          decoration: const InputDecoration(labelText: 'Priority', border: OutlineInputBorder()),
                          items: ['Low', 'Normal', 'High', 'Urgent'].map((p) => DropdownMenuItem(value: p, child: Text(p))).toList(),
                          onChanged: (v) => setS(() => priority = v ?? 'Normal'),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(controller: dueCtrl, decoration: const InputDecoration(labelText: 'Due (YYYY-MM-DD)', border: OutlineInputBorder())),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
              FilledButton(
                onPressed: () async {
                  final title = titleCtrl.text.trim();
                  if (title.length < 3) {
                    _toast('Enter at least 3 chars for title');
                    return;
                  }
                  try {
                    await TaskMsApi.action('create_task', {
                      'unit_id': unitId,
                      'project_id': ?projectId,
                      'title': title,
                      'description': descCtrl.text.trim(),
                      'priority': priority,
                      if (dueCtrl.text.trim().isNotEmpty) 'due_date': dueCtrl.text.trim(),
                      'assignees': [TaskMsApi.userId],
                    });
                    if (ctx.mounted) Navigator.pop(ctx);
                    await _load();
                    _toast('Task created');
                  } catch (e) {
                    _toast(e.toString().replaceFirst('Exception: ', ''));
                  }
                },
                child: const Text('Create'),
              ),
            ],
          );
        },
      ),
    );
  }

  Future<void> _openTaskDetails(Map<String, dynamic> t) async {
    final tid = t['id'].toString();
    String status = '${t['status'] ?? 'Assigned'}';
    final itemCtrl = TextEditingController();
    List<Map<String, dynamic>> checklist = [];
    try {
      checklist = await TaskMsApi.query(
        'task_checklist',
        filters: [
          {'col': 'task_id', 'op': 'eq', 'val': tid}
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
          padding: EdgeInsets.fromLTRB(16, 0, 16, MediaQuery.of(ctx).viewInsets.bottom + 18),
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('${t['task_no'] ?? ''} · ${t['priority'] ?? 'Normal'}', style: const TextStyle(fontSize: 12, color: Colors.grey, fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                Text('${t['title'] ?? ''}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                if ((t['description'] ?? '').toString().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text('${t['description']}'),
                ],
                const SizedBox(height: 12),
                DropdownButtonFormField<String>(
                  initialValue: ['Assigned', 'In Progress', 'Review', 'Completed'].contains(status) ? status : 'Assigned',
                  decoration: const InputDecoration(labelText: 'Status', border: OutlineInputBorder()),
                  items: ['Assigned', 'In Progress', 'Review', 'Completed'].map((s) => DropdownMenuItem(value: s, child: Text(s))).toList(),
                  onChanged: (v) async {
                    if (v == null) return;
                    try {
                      await TaskMsApi.action('change_status', {'task_id': tid, 'status': v});
                      setS(() => status = v);
                      await _load();
                    } catch (e) {
                      _toast(e.toString().replaceFirst('Exception: ', ''));
                    }
                  },
                ),
                const SizedBox(height: 14),
                const Text('Checklist / Subtasks', style: TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 4),
                ...checklist.map((c) {
                  final done = c['is_done'] == 1 || c['is_done'] == true;
                  return CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: done,
                    title: Text('${c['label']}', style: TextStyle(decoration: done ? TextDecoration.lineThrough : null)),
                    onChanged: (v) async {
                      try {
                        await TaskMsApi.action('toggle_checklist', {'task_id': tid, 'item_id': c['id'], 'is_done': v ?? false});
                        setS(() => c['is_done'] = (v ?? false) ? 1 : 0);
                      } catch (e) {
                        _toast(e.toString().replaceFirst('Exception: ', ''));
                      }
                    },
                  );
                }),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: itemCtrl,
                        decoration: const InputDecoration(hintText: 'Add checklist item...', isDense: true, border: OutlineInputBorder()),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton(
                      onPressed: () async {
                        final lbl = itemCtrl.text.trim();
                        if (lbl.length < 2) return;
                        try {
                          final r = await TaskMsApi.action('add_checklist', {'task_id': tid, 'label': lbl});
                          setS(() {
                            checklist.add({'id': r['id'], 'label': lbl, 'is_done': 0});
                            itemCtrl.clear();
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
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _toggleComplete(Map<String, dynamic> t) async {
    final next = t['status'] == 'Completed' ? 'In Progress' : 'Completed';
    try {
      await TaskMsApi.action('change_status', {'task_id': t['id'], 'status': next});
      await _load();
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    }
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.trim().toLowerCase();
    final filtered = _tasks.where((t) {
      if (t['archived_at'] != null) return false;
      if (_filter != 'All' && t['status'] != _filter) return false;
      if (q.isNotEmpty && !'${t['title']} ${t['task_no'] ?? ''}'.toLowerCase().contains(q)) return false;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Tasks & Timers', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(icon: const Icon(Icons.add_box_outlined), tooltip: 'Full Create Task', onPressed: _openCreateModal),
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openCreateModal,
        icon: const Icon(Icons.add_task),
        label: const Text('New Task'),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _quickCtrl,
                    onSubmitted: (_) => _quickAdd(),
                    decoration: const InputDecoration(
                      hintText: 'Quick add task...',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: _quickAdd, child: const Text('Add')),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
            child: TextField(
              decoration: const InputDecoration(
                prefixIcon: Icon(Icons.search),
                hintText: 'Search task...',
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
              padding: const EdgeInsets.symmetric(horizontal: 12),
              children: ['All', 'Assigned', 'In Progress', 'Review', 'Completed']
                  .map(
                    (f) => Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(f),
                        selected: _filter == f,
                        onSelected: (_) => setState(() => _filter = f),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : filtered.isEmpty
                    ? const Center(child: Text('No matching tasks'))
                    : RefreshIndicator(
                        onRefresh: _load,
                        child: ListView.builder(
                          padding: const EdgeInsets.fromLTRB(12, 6, 12, 90),
                          itemCount: filtered.length,
                          itemBuilder: (_, i) {
                            final t = filtered[i];
                            final done = t['status'] == 'Completed';
                            final tm = _timersByTask['${t['id']}'];
                            final tState = '${tm?['state'] ?? 'idle'}';
                            final secs = _elapsedSeconds(tm);
                            final isRunning = tState == 'running';
                            final isPaused = tState == 'paused';
                            return Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                onTap: () => _openTaskDetails(t),
                                leading: IconButton(
                                  icon: Icon(
                                    done ? Icons.check_circle : Icons.radio_button_unchecked,
                                    color: done ? const Color(0xFF10B981) : const Color(0xFF94A3B8),
                                  ),
                                  onPressed: () => _toggleComplete(t),
                                ),
                                title: Text(
                                  '${t['title'] ?? ''}',
                                  style: TextStyle(fontWeight: FontWeight.w700, decoration: done ? TextDecoration.lineThrough : null),
                                ),
                                subtitle: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text('${t['task_no'] ?? ''} · ${t['priority'] ?? 'Normal'} · ${t['status'] ?? ''}', style: const TextStyle(fontSize: 12)),
                                    const SizedBox(height: 4),
                                    Row(
                                      children: [
                                        Icon(Icons.timer_outlined, size: 14, color: isRunning ? Colors.green : Colors.grey),
                                        const SizedBox(width: 4),
                                        Text(
                                          _fmtDur(secs),
                                          style: TextStyle(
                                            fontSize: 12,
                                            fontWeight: FontWeight.w700,
                                            color: isRunning ? Colors.green.shade700 : const Color(0xFF475569),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                                trailing: IconButton.filledTonal(
                                  tooltip: isRunning ? 'Pause Timer' : (isPaused ? 'Resume Timer' : 'Start Timer'),
                                  icon: Icon(isRunning ? Icons.pause : Icons.play_arrow),
                                  onPressed: done
                                      ? null
                                      : () => _timerAction(t, isRunning ? 'pause' : (isPaused ? 'resume' : 'start')),
                                ),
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
