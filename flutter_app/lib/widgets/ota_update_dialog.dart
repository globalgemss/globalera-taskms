import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:http/http.dart' as http;
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import '../services/api.dart';

class OtaUpdateDialog extends StatefulWidget {
  final String version;
  final int buildNumber;
  final bool forceUpdate;
  final String apkUrl;
  final String releaseNotes;

  const OtaUpdateDialog({
    super.key,
    required this.version,
    required this.buildNumber,
    required this.forceUpdate,
    required this.apkUrl,
    required this.releaseNotes,
  });

  static Future<void> checkAndShow(BuildContext context, {bool manual = false}) async {
    try {
      final info = await TaskMsApi.checkOtaUpdate();
      final remoteBuild = int.tryParse('${info['build_number'] ?? 0}') ?? 0;
      if (!context.mounted) return;
      if (remoteBuild <= TaskMsApi.appBuildNumber) {
        if (manual) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text('You are on the latest version (v${TaskMsApi.appVersion})'),
            ),
          );
        }
        return;
      }
      final force = info['force_update'] == true;
      await showDialog(
        context: context,
        barrierDismissible: !force,
        builder: (_) => PopScope(
          canPop: !force,
          child: OtaUpdateDialog(
            version: '${info['version'] ?? ''}',
            buildNumber: remoteBuild,
            forceUpdate: force,
            apkUrl: '${info['apk_url'] ?? ''}',
            releaseNotes: '${info['release_notes'] ?? ''}',
          ),
        ),
      );
    } catch (e) {
      if (manual && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Update check failed: $e')),
        );
      }
    }
  }

  @override
  State<OtaUpdateDialog> createState() => _OtaUpdateDialogState();
}

class _OtaUpdateDialogState extends State<OtaUpdateDialog> {
  bool _downloading = false;
  double _progress = 0;
  int _receivedBytes = 0;
  int _totalBytes = 0;
  String? _status;
  String? _error;

  String _fmtMb(int bytes) => (bytes / (1024 * 1024)).toStringAsFixed(1);

  Future<void> _downloadAndInstall() async {
    setState(() {
      _downloading = true;
      _progress = 0;
      _receivedBytes = 0;
      _totalBytes = 0;
      _error = null;
      _status = 'Connecting...';
    });

    http.Client? client;
    IOSink? sink;
    try {
      final uri = Uri.parse(widget.apkUrl.trim());
      client = http.Client();
      final req = http.Request('GET', uri);
      final res = await client.send(req);

      if (res.statusCode < 200 || res.statusCode >= 300) {
        throw Exception('Server returned HTTP ${res.statusCode}. Use a direct .apk URL.');
      }

      final ct = (res.headers['content-type'] ?? '').toLowerCase();
      if (ct.contains('text/html')) {
        throw Exception('This URL is a web page, not a direct .apk file. Copy the link to open in browser.');
      }

      final total = res.contentLength ?? 0;
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/globalera-taskms-v${widget.version}.apk');
      if (await file.exists()) await file.delete();
      sink = file.openWrite();

      int received = 0;
      setState(() {
        _totalBytes = total;
        _status = 'Downloading update...';
      });

      await for (final chunk in res.stream) {
        sink.add(chunk);
        received += chunk.length;
        if (mounted) {
          setState(() {
            _receivedBytes = received;
            _progress = total > 0 ? (received / total).clamp(0.0, 1.0) : 0;
          });
        }
      }

      await sink.flush();
      await sink.close();
      sink = null;

      if (!mounted) return;
      setState(() => _status = 'Opening Android installer...');
      final result = await OpenFilex.open(
        file.path,
        type: 'application/vnd.android.package-archive',
      );
      if (result.type != ResultType.done && mounted) {
        setState(() {
          _downloading = false;
          _error = 'Installer message: ${result.message}. Allow "Install unknown apps" for Global Era TaskMS and retry.';
        });
      } else if (mounted) {
        setState(() {
          _downloading = false;
          _status = 'Installer launched!';
        });
      }
    } catch (e) {
      await sink?.close();
      if (mounted) {
        setState(() {
          _downloading = false;
          _error = e.toString().replaceFirst('Exception: ', '');
        });
      }
    } finally {
      client?.close();
    }
  }

  @override
  Widget build(BuildContext context) {
    final pct = (_progress * 100).round();
    return AlertDialog(
      title: Row(
        children: [
          Icon(
            Icons.system_update,
            color: widget.forceUpdate ? Colors.red.shade700 : Theme.of(context).colorScheme.primary,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              widget.forceUpdate ? 'Required Update: v${widget.version}' : 'Update Available: v${widget.version}',
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
          ),
        ],
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'v${TaskMsApi.appVersion} (build ${TaskMsApi.appBuildNumber}) → v${widget.version} (build ${widget.buildNumber})',
            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 12.5, color: Color(0xFF475569)),
          ),
          if (widget.releaseNotes.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(widget.releaseNotes, style: const TextStyle(fontSize: 13)),
          ],
          if (_downloading) ...[
            const SizedBox(height: 16),
            LinearProgressIndicator(value: _totalBytes > 0 ? _progress : null),
            const SizedBox(height: 6),
            Text(
              _totalBytes > 0
                  ? '$_status $pct% (${_fmtMb(_receivedBytes)} / ${_fmtMb(_totalBytes)} MB)'
                  : '$_status ${_fmtMb(_receivedBytes)} MB',
              style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600),
            ),
          ] else if (_status != null && _error == null) ...[
            const SizedBox(height: 12),
            Text(_status!, style: TextStyle(fontSize: 12.5, color: Colors.green.shade700, fontWeight: FontWeight.w600)),
          ],
          if (_error != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.red.shade50,
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(_error!, style: TextStyle(fontSize: 12, color: Colors.red.shade900)),
            ),
          ],
        ],
      ),
      actions: [
        if (!widget.forceUpdate && !_downloading)
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Later'),
          ),
        if (!_downloading && _error != null)
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: widget.apkUrl));
              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text('Download link copied')),
              );
            },
            child: const Text('Copy Link'),
          ),
        FilledButton.icon(
          onPressed: _downloading ? null : _downloadAndInstall,
          icon: Icon(_downloading ? Icons.downloading : Icons.download, size: 18),
          label: Text(_downloading ? 'Downloading...' : 'Download & Install'),
        ),
      ],
    );
  }
}
