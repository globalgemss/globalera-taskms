import 'package:flutter/material.dart';
import '../services/api.dart';

class NotesScreen extends StatefulWidget {
  const NotesScreen({super.key});

  @override
  State<NotesScreen> createState() => _NotesScreenState();
}

class _NotesScreenState extends State<NotesScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _notes = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await TaskMsApi.action('notes_list');
      final list = ((res['notes'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .where((n) => n['archived_at'] == null)
          .toList();
      if (mounted) setState(() => _notes = list);
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createNote() async {
    final titleCtrl = TextEditingController();
    final bodyCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('New Private Note'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Title')),
            const SizedBox(height: 10),
            TextField(controller: bodyCtrl, maxLines: 4, decoration: const InputDecoration(labelText: 'Note')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
        ],
      ),
    );
    if (ok == true && titleCtrl.text.trim().isNotEmpty) {
      await TaskMsApi.action('notes_create', {
        'kind': 'note',
        'title': titleCtrl.text.trim(),
        'body': bodyCtrl.text.trim(),
      });
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notes & Voice', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: _createNote,
        child: const Icon(Icons.add),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _notes.isEmpty
              ? const Center(child: Text('No notes yet. Tap + to add one.'))
              : ListView.builder(
                  padding: const EdgeInsets.all(12),
                  itemCount: _notes.length,
                  itemBuilder: (_, i) {
                    final n = _notes[i];
                    final isSticky = n['kind'] == 'sticky';
                    return Card(
                      color: isSticky ? const Color(0xFFFEF9C3) : Colors.white,
                      margin: const EdgeInsets.only(bottom: 10),
                      child: ListTile(
                        leading: Icon(
                          n['kind'] == 'voice'
                              ? Icons.mic
                              : isSticky
                                  ? Icons.sticky_note_2
                                  : Icons.description_outlined,
                          color: n['kind'] == 'voice'
                              ? const Color(0xFFE11D48)
                              : const Color(0xFF2563EB),
                        ),
                        title: Text((n['title'] ?? '').toString(),
                            style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: (n['body'] ?? '').toString().isNotEmpty
                            ? Text((n['body'] ?? '').toString(),
                                maxLines: 3, overflow: TextOverflow.ellipsis)
                            : null,
                      ),
                    );
                  },
                ),
    );
  }
}
