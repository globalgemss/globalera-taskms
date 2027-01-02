import 'package:flutter/material.dart';
import 'services/api.dart';
import 'screens/login_screen.dart';
import 'screens/main_shell.dart';

const List<({String name, Color seed, Brightness brightness})> kMaterialThemes = [
  (name: 'Royal Blue', seed: Color(0xFF2563EB), brightness: Brightness.light),
  (name: 'Emerald Pro', seed: Color(0xFF059669), brightness: Brightness.light),
  (name: 'Warm Amber', seed: Color(0xFFD97706), brightness: Brightness.light),
  (name: 'Deep Slate', seed: Color(0xFF3B82F6), brightness: Brightness.dark),
];

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await TaskMsApi.restore();
  runApp(const GlobalEraTaskMsApp());
}

class GlobalEraTaskMsApp extends StatefulWidget {
  const GlobalEraTaskMsApp({super.key});

  static GlobalEraTaskMsAppState? of(BuildContext context) =>
      context.findAncestorStateOfType<GlobalEraTaskMsAppState>();

  @override
  State<GlobalEraTaskMsApp> createState() => GlobalEraTaskMsAppState();
}

class GlobalEraTaskMsAppState extends State<GlobalEraTaskMsApp> {
  bool _loggedIn = TaskMsApi.token != null && TaskMsApi.profile != null;
  int _themeIdx = TaskMsApi.themeIndex.clamp(0, kMaterialThemes.length - 1);

  void _onAuthChanged() {
    setState(() {
      _loggedIn = TaskMsApi.token != null && TaskMsApi.profile != null;
    });
  }

  Future<void> switchTheme(int idx) async {
    final safe = idx.clamp(0, kMaterialThemes.length - 1);
    await TaskMsApi.setThemeIndex(safe);
    setState(() => _themeIdx = safe);
  }

  @override
  Widget build(BuildContext context) {
    final spec = kMaterialThemes[_themeIdx];
    final isDark = spec.brightness == Brightness.dark;
    return MaterialApp(
      title: 'Global Era TaskMS',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: spec.seed,
          brightness: spec.brightness,
        ),
        scaffoldBackgroundColor:
            isDark ? const Color(0xFF0F172A) : const Color(0xFFF4F6FA),
        cardTheme: CardThemeData(
          color: isDark ? const Color(0xFF1E293B) : Colors.white,
          elevation: 0,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(
              color: isDark ? const Color(0xFF334155) : const Color(0xFFE2E8F0),
            ),
          ),
        ),
        inputDecorationTheme: InputDecorationTheme(
          filled: true,
          fillColor: isDark ? const Color(0xFF1E293B) : Colors.white,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(12),
            borderSide: BorderSide(
              color: isDark ? const Color(0xFF334155) : const Color(0xFFCBD5E1),
            ),
          ),
        ),
      ),
      home: _loggedIn
          ? MainShell(onLogout: _onAuthChanged)
          : LoginScreen(onLoggedIn: _onAuthChanged),
    );
  }
}
