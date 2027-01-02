import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../services/api.dart';

class DriveScreen extends StatefulWidget {
  const DriveScreen({super.key});

  @override
  State<DriveScreen> createState() => _DriveScreenState();
}

class _DriveScreenState extends State<DriveScreen> {
  bool _loading = true;
  bool _uploading = false;
  bool _showTrash = false;
  String? _currentFolderId;
  String? _myPersonalId;
  String _search = '';
  String _sort = 'name_asc'; // name_asc, name_desc, newest, oldest
  final List<String?> _history = [];
  List<Map<String, dynamic>> _folders = [];
  List<Map<String, dynamic>> _files = [];

  static const _folderColors = [
    '#2563eb',
    '#059669',
    '#d97706',
    '#db2777',
    '#7c3aed',
    '#0f766e',
    '#475569',
  ];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Color _parseColor(String? hex) {
    final clean = (hex ?? '#2563eb').replaceAll('#', '');
    final val = int.tryParse('FF$clean', radix: 16);
    return Color(val ?? 0xFF2563EB);
  }

  String _fmtSize(dynamic raw) {
    final b = (raw as num?)?.toDouble() ?? 0;
    if (b >= 1024 * 1024) return '${(b / (1024 * 1024)).toStringAsFixed(1)} MB';
    if (b >= 1024) return '${(b / 1024).toStringAsFixed(0)} KB';
    return '${b.toInt()} B';
  }

  void _toast(String msg) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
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
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _openFolder(String id) {
    setState(() {
      _history.add(_currentFolderId);
      _currentFolderId = id;
    });
  }

  void _goBack() {
    setState(() {
      if (_history.isNotEmpty) {
        _currentFolderId = _history.removeLast();
      } else {
        _currentFolderId = null;
      }
    });
  }

  Future<void> _createFolder() async {
    final isAdmin = TaskMsApi.role == 'admin';
    final isStaff = TaskMsApi.role == 'staff';
    if (isStaff && _currentFolderId == null && _myPersonalId == null) {
      _toast('Open My Drive first to create subfolders.');
      return;
    }
    final nameCtrl = TextEditingController();
    String color = _folderColors.first;
    String vis = isStaff ? 'personal' : 'team_upload';

    await showDialog(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('New Folder'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: nameCtrl,
                  autofocus: true,
                  decoration: const InputDecoration(
                    labelText: 'Folder Name',
                    border: OutlineInputBorder(),
                  ),
                ),
                const SizedBox(height: 12),
                const Text('Color', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  children: _folderColors.map((hex) {
                    final sel = color == hex;
                    return GestureDetector(
                      onTap: () => setS(() => color = hex),
                      child: Container(
                        width: 28,
                        height: 28,
                        decoration: BoxDecoration(
                          color: _parseColor(hex),
                          shape: BoxShape.circle,
                          border: sel ? Border.all(color: Colors.black, width: 2.5) : null,
                        ),
                      ),
                    );
                  }).toList(),
                ),
                if (!isStaff) ...[
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: vis,
                    decoration: const InputDecoration(
                      labelText: 'Access Permission',
                      border: OutlineInputBorder(),
                    ),
                    items: [
                      const DropdownMenuItem(value: 'team_upload', child: Text('Team Upload & View')),
                      const DropdownMenuItem(value: 'team_view', child: Text('Team View Only')),
                      const DropdownMenuItem(value: 'manager', child: Text('Managers & Admin')),
                      if (isAdmin)
                        const DropdownMenuItem(value: 'admin', child: Text('Admin Only')),
                    ],
                    onChanged: (v) => setS(() => vis = v ?? 'team_upload'),
                  ),
                ],
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
            FilledButton(
              onPressed: () async {
                final name = nameCtrl.text.trim();
                if (name.length < 2) {
                  _toast('Enter at least 2 characters');
                  return;
                }
                final targetParent = isStaff && _currentFolderId == null
                    ? _myPersonalId
                    : _currentFolderId;
                try {
                  await TaskMsApi.action('drive_create_folder', {
                    'name': name,
                    'color': color,
                    'visibility': vis,
                    'parent_id': ?targetParent,
                  });
                  if (ctx.mounted) Navigator.pop(ctx);
                  _toast('Folder "$name" created');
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

  Future<void> _uploadFile() async {
    final targetFolder = TaskMsApi.role == 'staff' && _currentFolderId == null
        ? _myPersonalId
        : _currentFolderId;
    if (TaskMsApi.role == 'staff' && targetFolder == null) {
      _toast('Please open a folder before uploading.');
      return;
    }
    try {
      final pick = await FilePicker.platform.pickFiles(allowMultiple: false);
      if (pick == null || pick.files.isEmpty) return;
      final pf = pick.files.first;
      if (pf.path == null) {
        _toast('Could not read file path');
        return;
      }
      setState(() => _uploading = true);
      final up = await TaskMsApi.uploadFile(pf.path!, pf.name);
      final fileUrl = up['url']?.toString() ?? '';
      if (fileUrl.isEmpty) throw Exception('Upload failed');
      await TaskMsApi.action('drive_add_file', {
        'name': pf.name,
        'file_url': fileUrl,
        'size_bytes': up['size'] ?? pf.size,
        'mime_type': pf.extension != null ? 'application/${pf.extension}' : 'application/octet-stream',
        'folder_id': ?targetFolder,
      });
      _toast('Uploaded "${pf.name}"');
      await _load();
    } catch (e) {
      _toast(e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _uploading = false);
    }
  }

  Future<void> _renameItem(bool isFolder, Map<String, dynamic> item) async {
    final ctrl = TextEditingController(text: '${item['name'] ?? ''}');
    await showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Rename ${isFolder ? 'Folder' : 'File'}'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          FilledButton(
            onPressed: () async {
              final next = ctrl.text.trim();
              if (next.length < 2) return;
              try {
                await TaskMsApi.action(
                  isFolder ? 'drive_update_folder' : 'drive_update_file',
                  {'id': item['id'], 'name': next},
                );
                if (ctx.mounted) Navigator.pop(ctx);
                await _load();
                _toast('Renamed');
              } catch (e) {
                _toast(e.toString().replaceFirst('Exception: ', ''));
              }
            },
            child: const Text('Save'),
          ),
        ],
      ),
    );
  }

  Future<void> _previewFile(Map<String, dynamic> fi) async {
    final rawUrl = '${fi['file_url'] ?? ''}';
    final fullUrl = rawUrl.startsWith('http') ? rawUrl : '${TaskMsApi.baseUrl}$rawUrl';
    final mime = '${fi['mime_type'] ?? ''}'.toLowerCase();
    final name = '${fi['name'] ?? 'File'}'.toLowerCase();
    final isImg = mime.contains('image') ||
        name.endsWith('.jpg') ||
        name.endsWith('.jpeg') ||
        name.endsWith('.png') ||
        name.endsWith('.webp');

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('${fi['name'] ?? 'File'}', maxLines: 2, overflow: TextOverflow.ellipsis),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (isImg)
              ClipRRect(
                borderRadius: BorderRadius.circular(10),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxHeight: 280),
                  child: InteractiveViewer(
                    child: Image.network(
                      fullUrl,
                      headers: TaskMsApi.token != null
                          ? {'Authorization': 'Bearer ${TaskMsApi.token}'}
                          : null,
                      errorBuilder: (_, _, _) => const Padding(
                        padding: EdgeInsets.all(20),
                        child: Text('Preview unavailable'),
                      ),
                    ),
                  ),
                ),
              )
            else
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.insert_drive_file, size: 32, color: Color(0xFF059669)),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('${fi['mime_type'] ?? 'FILE'}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12)),
                          Text(_fmtSize(fi['size_bytes']), style: const TextStyle(fontSize: 12, color: Colors.grey)),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: fullUrl));
              _toast('File link copied');
            },
            child: const Text('Copy Link'),
          ),
          FilledButton(onPressed: () => Navigator.pop(ctx), child: const Text('Close')),
        ],
      ),
    );
  }

  List<Map<String, dynamic>> _sortItems(List<Map<String, dynamic>> list) {
    final copy = List<Map<String, dynamic>>.from(list);
    copy.sort((a, b) {
      if (_sort == 'name_asc') {
        return '${a['name'] ?? ''}'.toLowerCase().compareTo('${b['name'] ?? ''}'.toLowerCase());
      } else if (_sort == 'name_desc') {
        return '${b['name'] ?? ''}'.toLowerCase().compareTo('${a['name'] ?? ''}'.toLowerCase());
      } else if (_sort == 'oldest') {
        return '${a['created_at'] ?? ''}'.compareTo('${b['created_at'] ?? ''}');
      }
      return '${b['created_at'] ?? ''}'.compareTo('${a['created_at'] ?? ''}');
    });
    return copy;
  }

  @override
  Widget build(BuildContext context) {
    final isAdmin = TaskMsApi.role == 'admin';
    final q = _search.trim().toLowerCase();

    final trashCount = _folders.where((f) => f['archived_at'] != null).length +
        _files.where((f) => f['archived_at'] != null).length;

    final currentFolder = _currentFolderId == null
        ? null
        : _folders.cast<Map<String, dynamic>?>().firstWhere(
              (f) => f?['id'] == _currentFolderId,
              orElse: () => null,
            );

    final visibleFolders = _sortItems(_folders.where((f) {
      final trashed = f['archived_at'] != null;
      if (_showTrash) return trashed && (q.isEmpty || '${f['name']}'.toLowerCase().contains(q));
      if (trashed) return false;
      if (q.isNotEmpty) return '${f['name']}'.toLowerCase().contains(q);
      if (!isAdmin && f['parent_id'] == null && f['name'] == 'Staff Drive') return false;
      final effParent = !isAdmin && f['id'] == _myPersonalId ? null : f['parent_id'];
      return effParent == _currentFolderId;
    }).toList());

    final visibleFiles = _sortItems(_files.where((fi) {
      final trashed = fi['archived_at'] != null;
      if (_showTrash) return trashed && (q.isEmpty || '${fi['name']}'.toLowerCase().contains(q));
      if (trashed) return false;
      if (q.isNotEmpty) return '${fi['name']}'.toLowerCase().contains(q);
      return fi['folder_id'] == _currentFolderId;
    }).toList());

    return Scaffold(
      appBar: AppBar(
        leading: !_showTrash && _currentFolderId != null
            ? IconButton(icon: const Icon(Icons.arrow_back), onPressed: _goBack)
            : null,
        title: Text(
          _showTrash
              ? 'Trash ($trashCount)'
              : currentFolder != null
                  ? '${!isAdmin && currentFolder['id'] == _myPersonalId ? 'My Drive' : currentFolder['name']}'
                  : (isAdmin ? 'Documents & Drive' : 'My Drive'),
          style: const TextStyle(fontWeight: FontWeight.w800),
        ),
        actions: [
          PopupMenuButton<String>(
            icon: const Icon(Icons.sort),
            onSelected: (v) => setState(() => _sort = v),
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'name_asc', child: Text('Name (A → Z)')),
              PopupMenuItem(value: 'name_desc', child: Text('Name (Z → A)')),
              PopupMenuItem(value: 'newest', child: Text('Newest First')),
              PopupMenuItem(value: 'oldest', child: Text('Oldest First')),
            ],
          ),
          IconButton(
            tooltip: _showTrash ? 'Back to Drive' : 'Open Trash',
            icon: Badge(
              isLabelVisible: !_showTrash && trashCount > 0,
              label: Text('$trashCount'),
              child: Icon(_showTrash ? Icons.folder_open : Icons.delete_outline),
            ),
            onPressed: () => setState(() => _showTrash = !_showTrash),
          ),
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
        ],
      ),
      floatingActionButton: _showTrash
          ? (isAdmin && trashCount > 0
              ? FloatingActionButton.extended(
                  backgroundColor: const Color(0xFFE11D48),
                  foregroundColor: Colors.white,
                  onPressed: () async {
                    try {
                      await TaskMsApi.action('drive_empty_trash');
                      _toast('Trash emptied');
                      await _load();
                    } catch (e) {
                      _toast(e.toString().replaceFirst('Exception: ', ''));
                    }
                  },
                  icon: const Icon(Icons.delete_forever),
                  label: const Text('Empty Trash'),
                )
              : null)
          : Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                FloatingActionButton.small(
                  heroTag: 'drive_new_folder',
                  tooltip: 'New Folder',
                  onPressed: _createFolder,
                  child: const Icon(Icons.create_new_folder_outlined),
                ),
                const SizedBox(height: 10),
                FloatingActionButton.extended(
                  heroTag: 'drive_upload',
                  onPressed: _uploading ? null : _uploadFile,
                  icon: Icon(_uploading ? Icons.hourglass_top : Icons.upload_file),
                  label: Text(_uploading ? 'Uploading...' : 'Upload'),
                ),
              ],
            ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
                  child: TextField(
                    decoration: const InputDecoration(
                      prefixIcon: Icon(Icons.search),
                      hintText: 'Search folders & files...',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (v) => setState(() => _search = v),
                  ),
                ),
                Expanded(
                  child: RefreshIndicator(
                    onRefresh: _load,
                    child: ListView(
                      padding: const EdgeInsets.fromLTRB(12, 8, 12, 120),
                      children: [
                        ...visibleFolders.map((f) {
                          final label = !isAdmin && f['id'] == _myPersonalId
                              ? 'My Drive'
                              : (f['name'] ?? 'Folder').toString();
                          final starred = f['is_starred'] == 1 || f['is_starred'] == true;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              leading: Icon(Icons.folder, color: _parseColor(f['color']?.toString()), size: 30),
                              title: Row(
                                children: [
                                  Expanded(child: Text(label, style: const TextStyle(fontWeight: FontWeight.w700))),
                                  if (starred) const Icon(Icons.star, size: 16, color: Colors.amber),
                                ],
                              ),
                              subtitle: Text(
                                (f['visibility'] ?? '').toString().toUpperCase(),
                                style: const TextStyle(fontSize: 11),
                              ),
                              onTap: _showTrash ? null : () => _openFolder(f['id'].toString()),
                              trailing: PopupMenuButton<String>(
                                onSelected: (act) async {
                                  try {
                                    if (act == 'rename') {
                                      await _renameItem(true, f);
                                    } else if (act == 'star') {
                                      await TaskMsApi.action('drive_update_folder', {'id': f['id'], 'is_starred': !starred});
                                      await _load();
                                    } else if (act == 'trash') {
                                      await TaskMsApi.action('drive_update_folder', {'id': f['id'], 'archived': true});
                                      _toast('Moved to Trash');
                                      await _load();
                                    } else if (act == 'restore') {
                                      await TaskMsApi.action('drive_update_folder', {'id': f['id'], 'archived': false});
                                      _toast('Restored');
                                      await _load();
                                    } else if (act == 'delete') {
                                      await TaskMsApi.action('drive_delete_permanent', {'kind': 'folder', 'id': f['id']});
                                      _toast('Deleted permanently');
                                      await _load();
                                    }
                                  } catch (e) {
                                    _toast(e.toString().replaceFirst('Exception: ', ''));
                                  }
                                },
                                itemBuilder: (_) => _showTrash
                                    ? [
                                        const PopupMenuItem(value: 'restore', child: Text('Restore')),
                                        if (isAdmin || TaskMsApi.role == 'manager')
                                          const PopupMenuItem(value: 'delete', child: Text('Delete Forever')),
                                      ]
                                    : [
                                        const PopupMenuItem(value: 'rename', child: Text('Rename')),
                                        PopupMenuItem(value: 'star', child: Text(starred ? 'Unstar' : 'Star')),
                                        const PopupMenuItem(value: 'trash', child: Text('Move to Trash')),
                                      ],
                              ),
                            ),
                          );
                        }),
                        ...visibleFiles.map((fi) {
                          final starred = fi['is_starred'] == 1 || fi['is_starred'] == true;
                          return Card(
                            margin: const EdgeInsets.only(bottom: 8),
                            child: ListTile(
                              leading: const Icon(Icons.insert_drive_file_outlined, color: Color(0xFF059669)),
                              title: Row(
                                children: [
                                  Expanded(
                                    child: Text(
                                      (fi['name'] ?? 'File').toString(),
                                      style: const TextStyle(fontWeight: FontWeight.w600),
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  if (starred) const Icon(Icons.star, size: 16, color: Colors.amber),
                                ],
                              ),
                              subtitle: Text('${_fmtSize(fi['size_bytes'])} · ${fi['mime_type'] ?? 'FILE'}', style: const TextStyle(fontSize: 11.5)),
                              onTap: () => _previewFile(fi),
                              trailing: PopupMenuButton<String>(
                                onSelected: (act) async {
                                  try {
                                    if (act == 'preview') {
                                      await _previewFile(fi);
                                    } else if (act == 'rename') {
                                      await _renameItem(false, fi);
                                    } else if (act == 'star') {
                                      await TaskMsApi.action('drive_update_file', {'id': fi['id'], 'is_starred': !starred});
                                      await _load();
                                    } else if (act == 'trash') {
                                      await TaskMsApi.action('drive_update_file', {'id': fi['id'], 'archived': true});
                                      _toast('Moved to Trash');
                                      await _load();
                                    } else if (act == 'restore') {
                                      await TaskMsApi.action('drive_update_file', {'id': fi['id'], 'archived': false});
                                      _toast('Restored');
                                      await _load();
                                    } else if (act == 'delete') {
                                      await TaskMsApi.action('drive_delete_permanent', {'kind': 'file', 'id': fi['id']});
                                      _toast('Deleted permanently');
                                      await _load();
                                    }
                                  } catch (e) {
                                    _toast(e.toString().replaceFirst('Exception: ', ''));
                                  }
                                },
                                itemBuilder: (_) => _showTrash
                                    ? const [
                                        PopupMenuItem(value: 'restore', child: Text('Restore')),
                                        PopupMenuItem(value: 'delete', child: Text('Delete Forever')),
                                      ]
                                    : [
                                        const PopupMenuItem(value: 'preview', child: Text('Preview')),
                                        const PopupMenuItem(value: 'rename', child: Text('Rename')),
                                        PopupMenuItem(value: 'star', child: Text(starred ? 'Unstar' : 'Star')),
                                        const PopupMenuItem(value: 'trash', child: Text('Move to Trash')),
                                      ],
                              ),
                            ),
                          );
                        }),
                        if (visibleFolders.isEmpty && visibleFiles.isEmpty)
                          Padding(
                            padding: const EdgeInsets.all(36),
                            child: Center(
                              child: Text(_showTrash ? 'Trash is empty' : 'This folder is empty'),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
