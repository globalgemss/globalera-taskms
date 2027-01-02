import 'package:flutter/material.dart';
import '../services/api.dart';

class DriveScreen extends StatefulWidget {
  const DriveScreen({super.key});

  @override
  State<DriveScreen> createState() => _DriveScreenState();
}

class _DriveScreenState extends State<DriveScreen> {
  bool _loading = true;
  String? _currentFolderId;
  String? _myPersonalId;
  List<Map<String, dynamic>> _folders = [];
  List<Map<String, dynamic>> _files = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await TaskMsApi.action('drive_list');
      final f = ((res['folders'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      final fi = ((res['files'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList();
      if (mounted) {
        setState(() {
          _folders = f;
          _files = fi;
          _myPersonalId = res['my_personal_folder_id']?.toString();
        });
      }
    } catch (_) {
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    final visibleFolders = _folders.where((f) {
      if (f['archived_at'] != null) return false;
      if (!isAdmin && f['parent_id'] == null && f['name'] == 'Staff Drive') {
        return false;
      }
      final effParent =
          !isAdmin && f['id'] == _myPersonalId ? null : f['parent_id'];
      return effParent == _currentFolderId;
    }).toList();

    final visibleFiles = _files
        .where((fi) => fi['archived_at'] == null && fi['folder_id'] == _currentFolderId)
        .toList();

    return Scaffold(
      appBar: AppBar(
        leading: _currentFolderId != null
            ? IconButton(
                icon: const Icon(Icons.arrow_back),
                onPressed: () => setState(() => _currentFolderId = null),
              )
            : null,
        title: Text(
          isAdmin ? 'Documents & Drive' : 'My Drive',
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [IconButton(icon: const Icon(Icons.refresh), onPressed: _load)],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(12),
                children: [
                  ...visibleFolders.map((f) {
                    final label = !isAdmin && f['id'] == _myPersonalId
                        ? 'My Drive'
                        : (f['name'] ?? 'Folder').toString();
                    return Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: const Icon(Icons.folder, color: Color(0xFF2563EB), size: 28),
                        title: Text(label, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text((f['visibility'] ?? '').toString().toUpperCase(),
                            style: const TextStyle(fontSize: 11)),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => setState(() => _currentFolderId = f['id'].toString()),
                      ),
                    );
                  }),
                  ...visibleFiles.map(
                    (fi) => Card(
                      margin: const EdgeInsets.only(bottom: 8),
                      child: ListTile(
                        leading: const Icon(Icons.insert_drive_file_outlined, color: Color(0xFF059669)),
                        title: Text(
                          (fi['name'] ?? 'File').toString(),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text((fi['mime_type'] ?? 'FILE').toString()),
                      ),
                    ),
                  ),
                  if (visibleFolders.isEmpty && visibleFiles.isEmpty)
                    const Padding(
                      padding: EdgeInsets.all(32),
                      child: Center(child: Text('This folder is empty')),
                    ),
                ],
              ),
            ),
    );
  }
}
