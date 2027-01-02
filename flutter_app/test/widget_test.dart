import 'package:flutter_test/flutter_test.dart';
import 'package:globalera_taskms/main.dart';

void main() {
  testWidgets('App renders login screen when signed out', (WidgetTester tester) async {
    await tester.pumpWidget(const GlobalEraTaskMsApp());
    expect(find.text('Global Era TaskMS'), findsOneWidget);
  });
}
