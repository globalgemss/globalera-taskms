import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class TaskMsApi {
  static const String baseUrl =
      'https://globalera-taskms.globaleramultiservice.workers.dev';
  static const _tokenKey = 'taskms_jwt_token';
  static const _profileKey = 'taskms_profile_json';

  static String? token;
  static Map<String, dynamic>? profile;

  static Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    token = prefs.getString(_tokenKey);
    final raw = prefs.getString(_profileKey);
    if (raw != null && raw.isNotEmpty) {
      try {
        profile = jsonDecode(raw) as Map<String, dynamic>;
      } catch (_) {
        profile = null;
      }
    }
  }

  static Future<void> _saveSession(
    String accessToken,
    Map<String, dynamic> prof,
  ) async {
    token = accessToken;
    profile = prof;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, accessToken);
    await prefs.setString(_profileKey, jsonEncode(prof));
  }

  static Future<void> logout() async {
    token = null;
    profile = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_tokenKey);
    await prefs.remove(_profileKey);
  }

  static Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (token != null && token!.isNotEmpty)
          'Authorization': 'Bearer $token',
      };

  static bool get isSuperAdmin =>
      profile?['is_super_admin'] == true || profile?['is_super_admin'] == 1;
  static String get role => (profile?['role'] ?? 'staff').toString();
  static String get userId => (profile?['id'] ?? '').toString();
  static String get fullName => (profile?['full_name'] ?? 'User').toString();
  static String get userCode => (profile?['user_code'] ?? '').toString();
  static String get orgName =>
      (profile?['organization']?['name'] ?? 'Global Era TaskMS').toString();

  static Future<Map<String, dynamic>> login(
    String email,
    String password,
  ) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'email': email.trim(), 'password': password}),
    );
    final data = _decode(res);
    final accessToken = data['session']?['access_token']?.toString() ?? '';
    final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
    if (accessToken.isEmpty) throw Exception('Login failed: no token received');
    await _saveSession(accessToken, prof);
    return prof;
  }

  static Future<Map<String, dynamic>> staffLogin(
    String rawToken,
    String pin,
  ) async {
    // Support pasting full URL (https://.../u/TOKEN) or raw token
    var clean = rawToken.trim();
    if (clean.contains('/u/')) {
      clean = clean.split('/u/').last.split('?').first.split('#').first;
    }
    final res = await http.post(
      Uri.parse('$baseUrl/api/staff-auth'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'token': clean, 'pin': pin.trim()}),
    );
    final data = _decode(res);
    final accessToken = data['session']?['access_token']?.toString() ?? '';
    final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
    if (accessToken.isEmpty) throw Exception('Staff login failed');
    await _saveSession(accessToken, prof);
    return prof;
  }

  static Future<Map<String, dynamic>> action(
    String name, [
    Map<String, dynamic> payload = const {},
  ]) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/task-api'),
      headers: _headers(),
      body: jsonEncode({'action': name, ...payload}),
    );
    return _decode(res);
  }

  static Future<List<Map<String, dynamic>>> query(
    String table, {
    String select = '*',
    List<Map<String, dynamic>> filters = const [],
    String? orderColumn,
    bool ascending = false,
    int limit = 100,
  }) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/query'),
      headers: _headers(),
      body: jsonEncode({
        'table': table,
        'select': select,
        'filters': filters,
        if (orderColumn != null)
          'order': [{'column': orderColumn, 'ascending': ascending}],
        'limit': limit,
      }),
    );
    final data = _decode(res);
    final rows = (data['data'] as List<dynamic>?) ?? [];
    return rows.map((e) => Map<String, dynamic>.from(e as Map)).toList();
  }

  static Map<String, dynamic> _decode(http.Response res) {
    final text = res.body.isEmpty ? '{}' : res.body;
    final parsed = jsonDecode(text);
    final map = parsed is Map<String, dynamic>
        ? parsed
        : <String, dynamic>{'data': parsed};
    if (res.statusCode >= 400) {
      throw Exception(map['error']?.toString() ?? 'Request failed (${res.statusCode})');
    }
    return map;
  }
}
