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

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await Future.wait([
        TaskMsApi.query('business_units', limit: 50),
        TaskMsApi.query('projects', limit: 200),
      ]);
      if (mounted) {
        setState(() {
          _units = res[0];
          _projects = res[1];
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final visible = _projects.where((p) {
      if (_selectedUnitId == null) return true;
      return p['unit_id'] == _selectedUnitId;
    }).toList();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Workspaces & Projects', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (_units.isNotEmpty)
                  SizedBox(
                    height: 48,
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                      children: [
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
                            label: const Text('All Workspaces'),
                            selected: _selectedUnitId == null,
                            onSelected: (_) => setState(() => _selectedUnitId = null),
                          ),
                        ),
                        ..._units.map(
                          (u) => Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ChoiceChip(
                              label: Text((u['name'] ?? 'Unit').toString()),
                              selected: _selectedUnitId == u['id'],
                              onSelected: (_) =>
                                  setState(() => _selectedUnitId = u['id'].toString()),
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
                            padding: const EdgeInsets.all(12),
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
                                  subtitle: Text(
                                    '${p['project_no'] ?? ''} · ${p['status'] ?? 'Active'}',
                                  ),
                                  trailing: const Icon(Icons.chevron_right),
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
