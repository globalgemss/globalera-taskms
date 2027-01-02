import 'package:flutter/material.dart';
import '../services/api.dart';

class NoticesScreen extends StatefulWidget {
  const NoticesScreen({super.key});

  @override
  State<NoticesScreen> createState() => _NoticesScreenState();
}

class _NoticesScreenState extends State<NoticesScreen> {
  bool _loading = true;
  List<Map<String, dynamic>> _notices = [];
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

  Color _parseColor(String? hex, Color fallback) {
    if (hex == null || hex.isEmpty) return fallback;
    final clean = hex.replaceAll('#', '');
    final val = int.tryParse(clean.length == 6 ? 'FF$clean' : clean, radix: 16);
    return val != null ? Color(val) : fallback;
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await Future.wait([
        TaskMsApi.query('notices', limit: 100),
        TaskMsApi.query('business_units', limit: 30),
      ]);
      if (mounted) {
        setState(() {
          _notices = res[0];
          _units = res[1];
        });
      }
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _createNotice() async {
    if (_units.isEmpty) return;
    String unitId = _units.first['id'].toString();
    String priority = 'Normal';
    String style = 'card';
    String bg = '#1e3a8a';
    String fg = '#ffffff';
    final titleCtrl = TextEditingController();
    final msgCtrl = TextEditingController();

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Publish Notice'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: titleCtrl, decoration: const InputDecoration(labelText: 'Notice Title', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                TextField(controller: msgCtrl, maxLines: 3, decoration: const InputDecoration(labelText: 'Message', border: OutlineInputBorder())),
                const SizedBox(height: 8),
                DropdownButtonFormField<String>(
                  initialValue: unitId,
                  decoration: const InputDecoration(labelText: 'Workspace', border: OutlineInputBorder()),
                  items: _units.map((u) => DropdownMenuItem(value: u['id'].toString(), child: Text('${u['name']}'))).toList(),
                  onChanged: (v) => setS(() => unitId = v ?? unitId),
                ),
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
                      child: DropdownButtonFormField<String>(
                        initialValue: style,
                        decoration: const InputDecoration(labelText: 'Style', border: OutlineInputBorder()),
                        items: const [
                          DropdownMenuItem(value: 'card', child: Text('Card')),
                          DropdownMenuItem(value: 'fixed', child: Text('Fixed Banner')),
                          DropdownMenuItem(value: 'scroll', child: Text('Scrolling')),
                        ],
                        onChanged: (v) => setS(() => style = v ?? 'card'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  children: [
                    ('#1e3a8a', '#ffffff', 'Blue'),
                    ('#065f46', '#ffffff', 'Green'),
                    ('#991b1b', '#ffffff', 'Alert'),
                    ('#fef3c7', '#78350f', 'Amber'),
                  ].map((p) => ChoiceChip(
                        label: Text(p.$3),
                        selected: bg == p.$1,
                        onSelected: (_) => setS(() {
                          bg = p.$1;
                          fg = p.$2;
                        }),
                      )).toList(),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                if (titleCtrl.text.trim().isEmpty || msgCtrl.text.trim().isEmpty) return;
                try {
                  await TaskMsApi.action('create_notice', {
                    'unit_id': unitId,
                    'title': titleCtrl.text.trim(),
                    'message': msgCtrl.text.trim(),
                    'priority': priority,
                    'display_style': style,
                    'bg_color': bg,
                    'text_color': fg,
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _toast('Notice published');
                  await _load();
                } catch (e) {
                  _toast(e.toString().replaceFirst('Exception: ', ''));
                }
              },
              child: const Text('Publish'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notices Board', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              onPressed: _createNotice,
              icon: const Icon(Icons.campaign),
              label: const Text('New Notice'),
            )
          : null,
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(12, 10, 12, 90),
                children: [
                  ..._notices.map((n) {
                    final bg = _parseColor(n['bg_color']?.toString(), Colors.white);
                    final fg = _parseColor(n['text_color']?.toString(), const Color(0xFF0F172A));
                    final active = n['is_active'] == 1 || n['is_active'] == true;
                    return Card(
                      color: bg,
                      margin: const EdgeInsets.only(bottom: 10),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    '${n['title'] ?? ''}',
                                    style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: fg),
                                  ),
                                ),
                                if (isAdmin)
                                  Switch(
                                    value: active,
                                    onChanged: (v) async {
                                      try {
                                        await TaskMsApi.action('toggle_notice', {'notice_id': n['id'], 'is_active': v});
                                        await _load();
                                      } catch (e) {
                                        _toast(e.toString().replaceFirst('Exception: ', ''));
                                      }
                                    },
                                  ),
                              ],
                            ),
                            Text('${n['message'] ?? ''}', style: TextStyle(color: fg.withValues(alpha: 0.92), fontSize: 13)),
                            const SizedBox(height: 6),
                            Text(
                              '${n['priority'] ?? 'Normal'} · ${(n['display_style'] ?? 'card').toString().toUpperCase()}',
                              style: TextStyle(fontSize: 11, color: fg.withValues(alpha: 0.72), fontWeight: FontWeight.w700),
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
                  if (_notices.isEmpty) const Center(child: Padding(padding: EdgeInsets.all(32), child: Text('No notices published'))),
                ],
              ),
            ),
    );
  }
}
