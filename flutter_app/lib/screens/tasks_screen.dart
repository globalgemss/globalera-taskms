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
  List<Map<String, dynamic>> _tasks = [];
  List<Map<String, dynamic>> _units = [];
  final _quickCtrl = TextEditingController();

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _quickCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([
        TaskMsApi.query('tasks', limit: 200),
        TaskMsApi.query('business_units', limit: 50),
      ]);
      if (mounted) {
        setState(() {
          _tasks = results[0];
          _units = results[1];
        });
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    } finally {
      if (mounted) setState(() => _loading = false);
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
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Task created!')),
        );
      }
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    }
  }

  Future<void> _toggleComplete(Map<String, dynamic> t) async {
    final next = t['status'] == 'Completed' ? 'In Progress' : 'Completed';
    try {
      await TaskMsApi.action('change_status', {
        'task_id': t['id'],
        'status': next,
      });
      await _load();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _tasks.where((t) {
      if (t['archived_at'] != null) return false;
      if (_filter == 'All') return true;
      return t['status'] == _filter;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Tasks', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _quickCtrl,
                    onSubmitted: (_) => _quickAdd(),
                    decoration: InputDecoration(
                      hintText: TaskMsApi.role == 'staff'
                          ? 'Quick add My Task...'
                          : 'Quick add card...',
                      isDense: true,
                      prefixIcon: const Icon(Icons.add_task, size: 20),
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                FilledButton(onPressed: _quickAdd, child: const Text('Add')),
              ],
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
                          padding: const EdgeInsets.all(12),
                          itemCount: filtered.length,
                          itemBuilder: (_, i) {
                            final t = filtered[i];
                            final done = t['status'] == 'Completed';
                            return Card(
                              margin: const EdgeInsets.only(bottom: 8),
                              child: ListTile(
                                leading: IconButton(
                                  icon: Icon(
                                    done
                                        ? Icons.check_circle
                                        : Icons.radio_button_unchecked,
                                    color: done
                                        ? const Color(0xFF10B981)
                                        : const Color(0xFF94A3B8),
                                  ),
                                  onPressed: () => _toggleComplete(t),
                                ),
                                title: Text(
                                  (t['title'] ?? '').toString(),
                                  style: TextStyle(
                                    fontWeight: FontWeight.w700,
                                    decoration: done ? TextDecoration.lineThrough : null,
                                  ),
                                ),
                                subtitle: Text(
                                  '${t['task_no'] ?? ''} · ${t['priority'] ?? 'Normal'} · ${t['status'] ?? ''}',
                                  style: const TextStyle(fontSize: 12),
                                ),
                                trailing: Text(
                                  '${t['progress'] ?? 0}%',
                                  style: const TextStyle(fontWeight: FontWeight.w700),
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
