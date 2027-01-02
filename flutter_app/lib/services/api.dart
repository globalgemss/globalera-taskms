import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';

class TaskMsApi {
  static const String baseUrl =
      'https://globalera-taskms.globaleramultiservice.workers.dev';
  static const String appVersion = '2.4.0';
  static const int appBuildNumber = 6;

  static const _tokenKey = 'taskms_jwt_token';
  static const _profileKey = 'taskms_profile_json';
  static const _themeKey = 'taskms_material_theme_idx';
  static const _lastPhoneKey = 'taskms_last_phone';

  static String? token;
  static Map<String, dynamic>? profile;
  static int themeIndex = 0;
  static String lastPhone = '';

  static Future<void> restore() async {
    final prefs = await SharedPreferences.getInstance();
    token = prefs.getString(_tokenKey);
    themeIndex = prefs.getInt(_themeKey) ?? 0;
    lastPhone = prefs.getString(_lastPhoneKey) ?? '';
    final raw = prefs.getString(_profileKey);
    if (raw != null && raw.isNotEmpty) {
      try {
        profile = jsonDecode(raw) as Map<String, dynamic>;
      } catch (_) {
        profile = null;
      }
    }
  }

  static Future<void> setThemeIndex(int idx) async {
    themeIndex = idx;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setInt(_themeKey, idx);
  }

  static Future<void> _saveSession(
    String accessToken,
    Map<String, dynamic> prof, {
    String? phone,
  }) async {
    token = accessToken;
    profile = prof;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_tokenKey, accessToken);
    await prefs.setString(_profileKey, jsonEncode(prof));
    if (phone != null && phone.isNotEmpty) {
      lastPhone = phone;
      await prefs.setString(_lastPhoneKey, phone);
    }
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

  // ---- Unified Phone Auth (Aakash SMS OTP + 6-digit PIN) ----
  static Future<Map<String, dynamic>> checkPhone(String phone) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/phone/check'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'phone': phone.trim()}),
    );
    return _decode(res);
  }

  static Future<Map<String, dynamic>> requestPhoneOtp(String phone) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/phone/request-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'phone': phone.trim()}),
    );
    return _decode(res);
  }

  static Future<Map<String, dynamic>> verifyPhoneOtp(
    String phone,
    String otp,
  ) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/phone/verify-otp'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'phone': phone.trim(), 'otp': otp.trim()}),
    );
    final data = _decode(res);
    final accessToken = data['session']?['access_token']?.toString() ?? '';
    final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
    if (accessToken.isEmpty) throw Exception('OTP verification failed');
    await _saveSession(accessToken, prof, phone: phone.trim());
    return data;
  }

  static Future<Map<String, dynamic>> loginWithAppPin(
    String phone,
    String pin,
  ) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/phone/pin-login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'phone': phone.trim(), 'pin': pin.trim()}),
    );
    final data = _decode(res);
    final accessToken = data['session']?['access_token']?.toString() ?? '';
    final prof = (data['profile'] as Map<String, dynamic>?) ?? {};
    if (accessToken.isEmpty) throw Exception('PIN login failed');
    await _saveSession(accessToken, prof, phone: phone.trim());
    return prof;
  }

  static Future<void> setAppPin(String pin) async {
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/phone/set-pin'),
      headers: _headers(),
      body: jsonEncode({'pin': pin.trim()}),
    );
    _decode(res);
  }

  // ---- OTA Update Check ----
  static Future<Map<String, dynamic>> checkOtaUpdate() async {
    final res = await http.get(Uri.parse('$baseUrl/api/app/version'));
    return _decode(res);
  }

  // ---- Upload File to Cloudflare R2 ----
  static Future<Map<String, dynamic>> uploadFile(String filePath, String fileName) async {
    final req = http.MultipartRequest('POST', Uri.parse('$baseUrl/api/files/upload'));
    if (token != null && token!.isNotEmpty) {
      req.headers['Authorization'] = 'Bearer $token';
    }
    req.files.add(await http.MultipartFile.fromPath('file', filePath, filename: fileName));
    final streamed = await req.send();
    final res = await http.Response.fromStream(streamed);
    return _decode(res);
  }

  // ---- Email + Password Fallback ----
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
